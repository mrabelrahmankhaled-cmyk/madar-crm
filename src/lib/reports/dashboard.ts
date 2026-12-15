// Server-only. Dashboard widget data for /reports.
//
// Shared by the reports page (initial render: all widgets computed on the
// server, in parallel, with the page) and by the reports server actions
// (manual refresh / newly added widget). Auth and the view_reports check are
// done by the caller once; every query below runs with the user's own RLS
// client, exactly like before.
import { startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, addDays, subDays } from 'date-fns'

export type ChartDataPoint = {
  x: string
  y?: number // For 1D charts
  [key: string]: any // For 2D / Stacked charts
}

export type DynamicChartResult =
  | { success: true; data: ChartDataPoint[]; keys?: string[] }
  | { success: false; error: string }

export type ChartOperation = 'COUNT' | 'SUM' | 'AVG'
export type DateFilter = 'ALL' | 'TODAY' | 'YESTERDAY' | 'TOMORROW' | 'THIS_WEEK' | 'THIS_MONTH'
export type OwnerFilter = 'ALL' | 'MINE'

export interface ChartConfig {
  id: string
  title: string
  xAxis: string
  yAxis: string
  operation: ChartOperation
  type: string
  subGroupByColumn?: string
  dateFilter?: DateFilter
  dateColumn?: string
  ownerFilter?: OwnerFilter
  ownerIds?: string[]
}

/** Widgets shown when the user has not saved a dashboard yet. */
export const DEFAULT_DASHBOARD_CONFIGS: ChartConfig[] = [
  { id: '1', title: 'توزيع حالات العملاء للموظفين', xAxis: 'owner_id', yAxis: 'id', subGroupByColumn: 'lead_status', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' },
  { id: '2', title: 'مصادر العملاء', xAxis: 'lead_source', yAxis: 'id', operation: 'COUNT', type: 'DONUT', dateFilter: 'ALL', dateColumn: 'created_at' },
  { id: '3', title: 'توزيع العملاء على الموظفين', xAxis: 'owner_id', yAxis: 'id', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' },
  { id: '4', title: 'عدد العملاء بناء على الحالة', xAxis: 'lead_status', yAxis: 'id', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' },
]

/** At most this many widgets are computed per request. */
export const MAX_WIDGETS = 24

// Safelists for SQL injection prevention
const ALLOWED_CATEGORICAL_COLUMNS = ['lead_status', 'lead_source', 'owner_id', 'created_at']
const ALLOWED_NUMERIC_COLUMNS = ['id']
const ALLOWED_DATE_COLUMNS = ['created_at', 'last_contact_date', 'next_followup_date']
const CUSTOM_FIELD_RE = /^custom\.[A-Za-z0-9_]{1,64}$/

function validate(config: ChartConfig): string | null {
  const { xAxis, yAxis, subGroupByColumn, dateColumn = 'created_at', operation } = config
  if (!['COUNT', 'SUM', 'AVG'].includes(operation)) return 'العملية غير مدعومة.'
  const ok = (col: string, allowed: string[]) => (col.startsWith('custom.') ? CUSTOM_FIELD_RE.test(col) : allowed.includes(col))
  if (subGroupByColumn && !ok(subGroupByColumn, ALLOWED_CATEGORICAL_COLUMNS)) return 'حقل التصنيف الفرعي غير مدعوم.'
  if (!ok(xAxis, ALLOWED_CATEGORICAL_COLUMNS)) return 'حقل المحور الأفقي (X) غير مدعوم.'
  if (!ok(yAxis, ALLOWED_NUMERIC_COLUMNS)) return 'حقل المحور الرأسي (Y) غير مدعوم.'
  if (!ok(dateColumn, ALLOWED_DATE_COLUMNS)) return 'حقل التاريخ غير مدعوم.'
  return null
}

function dateRange(dateFilter: DateFilter): { start?: Date; end?: Date } {
  if (dateFilter === 'ALL') return {}
  const now = new Date()
  switch (dateFilter) {
    case 'YESTERDAY': return { start: startOfDay(subDays(now, 1)), end: endOfDay(subDays(now, 1)) }
    case 'TOMORROW': return { start: startOfDay(addDays(now, 1)), end: endOfDay(addDays(now, 1)) }
    case 'THIS_WEEK': return { start: startOfWeek(now, { weekStartsOn: 0 }), end: endOfWeek(now, { weekStartsOn: 0 }) }
    case 'THIS_MONTH': return { start: startOfMonth(now), end: endOfMonth(now) }
    case 'TODAY':
    default: return { start: startOfDay(now), end: endOfDay(now) }
  }
}

function reshape(rows: any[], config: ChartConfig, profileMap: Map<string, string>): DynamicChartResult {
  const { xAxis, subGroupByColumn } = config
  const label = (val: any, col: string) => {
    if (!val || val === 'غير محدد' || val === 'null') return 'غير محدد'
    if (col === 'owner_id') return profileMap.get(String(val)) || 'مستخدم غير معروف'
    return String(val)
  }

  if (subGroupByColumn) {
    // 2D stacked data
    const aggregates: Record<string, Record<string, number>> = {}
    const allKeys = new Set<string>()
    for (const row of rows) {
      const xValue = label(row.x, xAxis)
      const subValue = label(row.sub, subGroupByColumn)
      allKeys.add(subValue)
      if (!aggregates[xValue]) aggregates[xValue] = {}
      aggregates[xValue][subValue] = Number((Number(row.y) || 0).toFixed(2))
    }
    const keys = Array.from(allKeys)
    const data = Object.entries(aggregates)
      .map(([x, sub]) => {
        const point: ChartDataPoint = { x }
        let total = 0
        for (const k of keys) { point[k] = sub[k] || 0; total += point[k] }
        return { point, total }
      })
      .sort((a, b) => b.total - a.total)
      .map(({ point }) => point)
    return { success: true, data, keys }
  }

  // 1D data
  const data = rows
    .map((row) => ({ x: label(row.x, xAxis), y: Number((Number(row.y) || 0).toFixed(2)) }))
    .sort((a, b) => (b.y || 0) - (a.y || 0))
  return { success: true, data }
}

/**
 * Data for several widgets at once: one parallel wave of get_dynamic_chart_data
 * calls, and the employee-name lookup done once for all of them.
 * The caller must already have checked the session and view_reports.
 */
export async function computeDashboardData(
  supabase: any,
  userId: string,
  configs: ChartConfig[],
): Promise<Record<string, DynamicChartResult>> {
  const list = configs.slice(0, MAX_WIDGETS)
  const needsNames = list.some((c) => c.xAxis === 'owner_id' || c.subGroupByColumn === 'owner_id')

  const [profileMap, ...rows] = await Promise.all([
    needsNames
      ? supabase.from('profiles').select('id, full_name').then(({ data }: any) =>
          new Map<string, string>(((data ?? []) as any[]).map((p) => [p.id, p.full_name])))
      : Promise.resolve(new Map<string, string>()),
    ...list.map(async (config) => {
      const invalid = validate(config)
      if (invalid) return { error: invalid }
      const dateFilter = config.dateFilter ?? 'ALL'
      const { start, end } = dateRange(dateFilter)
      const ownerIds = config.ownerIds ?? []
      const { data, error } = await supabase.rpc('get_dynamic_chart_data', {
        x_col: config.xAxis,
        y_col: config.yAxis,
        op: config.operation,
        sub_col: config.subGroupByColumn || null,
        date_col: dateFilter !== 'ALL' ? (config.dateColumn ?? 'created_at') : null,
        start_date: start ? start.toISOString() : null,
        end_date: end ? end.toISOString() : null,
        owner_ids_filter: config.ownerFilter === 'MINE' ? [userId] : (ownerIds.length > 0 ? ownerIds : null),
      })
      if (error) return { error: 'فشل جلب البيانات: ' + error.message }
      return { rows: (data ?? []) as any[] }
    }),
  ])

  const out: Record<string, DynamicChartResult> = {}
  list.forEach((config, i) => {
    const r = rows[i] as { error?: string; rows?: any[] }
    out[config.id] = r.error
      ? { success: false, error: r.error }
      : r.rows && r.rows.length > 0
        ? reshape(r.rows, config, profileMap)
        : { success: true, data: [] }
  })
  return out
}

/** Same rule the reports page uses: view_reports, or the legacy ADMIN role. */
export async function canViewReports(supabase: any, userId: string): Promise<boolean> {
  const { data: hasPerm } = await supabase.rpc('has_permission', { req_permission: 'view_reports' })
  if (hasPerm) return true
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', userId).single()
  return (profile as any)?.role === 'ADMIN'
}
