'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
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
  operation: 'COUNT' | 'SUM' | 'AVG'
  type: string
  subGroupByColumn?: string
  dateFilter?: 'ALL' | 'TODAY' | 'YESTERDAY' | 'TOMORROW' | 'THIS_WEEK' | 'THIS_MONTH'
  dateColumn?: string
  ownerFilter?: 'ALL' | 'MINE'
  ownerIds?: string[]
}

// Safelists for SQL injection prevention
const ALLOWED_CATEGORICAL_COLUMNS = ['lead_status', 'lead_source', 'owner_id', 'created_at']
const ALLOWED_NUMERIC_COLUMNS = ['id']
const ALLOWED_DATE_COLUMNS = ['created_at', 'last_contact_date', 'next_followup_date'] // assume next_followup_date exists in custom or base

export async function generateDynamicChartData(
  tableName: string,
  xAxisColumn: string,
  yAxisColumn: string,
  operation: ChartOperation,
  options?: {
    subGroupByColumn?: string
    dateFilter?: DateFilter
    dateColumn?: string
    ownerFilter?: OwnerFilter
    ownerIds?: string[]
  }
): Promise<DynamicChartResult> {
  const { subGroupByColumn, dateFilter = 'ALL', dateColumn = 'created_at', ownerFilter = 'ALL', ownerIds = [] } = options || {}

  // ── 1. Strict Validation ──────────────────────────
  if (tableName !== 'leads') {
    return { success: false, error: 'التقارير الديناميكية مدعومة لجدول العملاء فقط.' }
  }

  const isCustomX = xAxisColumn.startsWith('custom.')
  const actualXToFetch = isCustomX ? 'custom_data' : xAxisColumn

  const isCustomY = yAxisColumn.startsWith('custom.')
  const actualYToFetch = isCustomY ? 'custom_data' : yAxisColumn

  let actualSubXToFetch: string | null = null
  let isCustomSubX = false
  if (subGroupByColumn) {
    isCustomSubX = subGroupByColumn.startsWith('custom.')
    actualSubXToFetch = isCustomSubX ? 'custom_data' : subGroupByColumn
    if (!isCustomSubX && !ALLOWED_CATEGORICAL_COLUMNS.includes(actualSubXToFetch)) {
      return { success: false, error: 'حقل التصنيف الفرعي غير مدعوم.' }
    }
  }

  if (!isCustomX && !ALLOWED_CATEGORICAL_COLUMNS.includes(actualXToFetch)) {
    return { success: false, error: 'حقل المحور الأفقي (X) غير مدعوم.' }
  }
  if (!isCustomY && !ALLOWED_NUMERIC_COLUMNS.includes(actualYToFetch)) {
    return { success: false, error: 'حقل المحور الرأسي (Y) غير مدعوم.' }
  }
  
  const isCustomDate = dateColumn.startsWith('custom.')
  const actualDateToFetch = isCustomDate ? 'custom_data' : dateColumn
  if (!isCustomDate && !ALLOWED_DATE_COLUMNS.includes(actualDateToFetch)) {
    return { success: false, error: 'حقل التاريخ غير مدعوم.' }
  }

  // ── 2. Auth & RLS Check ──────────────────────────────────────────────────
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'غير مصرح.' }

  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_reports' })
  if (!hasPerm) {
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (!profile || (profile as any).role !== 'ADMIN') {
      return { success: false, error: 'غير مصرح لعرض التقارير.' }
    }
  }

  // ── 3. Build Date Filter ──────────────────────────────────────────────────
  let startDate: Date | undefined, endDate: Date | undefined
  if (dateFilter !== 'ALL') {
    const now = new Date()
    switch (dateFilter) {
      case 'TODAY':
        startDate = startOfDay(now)
        endDate = endOfDay(now)
        break
      case 'YESTERDAY':
        startDate = startOfDay(subDays(now, 1))
        endDate = endOfDay(subDays(now, 1))
        break
      case 'TOMORROW':
        startDate = startOfDay(addDays(now, 1))
        endDate = endOfDay(addDays(now, 1))
        break
      case 'THIS_WEEK':
        startDate = startOfWeek(now, { weekStartsOn: 0 })
        endDate = endOfWeek(now, { weekStartsOn: 0 })
        break
      case 'THIS_MONTH':
        startDate = startOfMonth(now)
        endDate = endOfMonth(now)
        break
      default:
        startDate = startOfDay(now)
        endDate = endOfDay(now)
    }
  }

  // ── 4. Call PostgreSQL RPC ────────────────────────────────────────────────
  const rpcParams = {
    x_col: xAxisColumn,
    y_col: yAxisColumn,
    op: operation,
    sub_col: subGroupByColumn || null,
    date_col: dateFilter !== 'ALL' ? dateColumn : null,
    start_date: startDate ? startDate.toISOString() : null,
    end_date: endDate ? endDate.toISOString() : null,
    owner_ids_filter: ownerFilter === 'MINE' ? [user.id] : (ownerIds && ownerIds.length > 0 ? ownerIds : null)
  }

  const { data: rawData, error } = await (supabase as any).rpc('get_dynamic_chart_data', rpcParams)

  if (error) {
    return { success: false, error: 'فشل جلب البيانات: ' + error.message }
  }

  const dataArray = (rawData || []) as any[]

  if (!dataArray || dataArray.length === 0) {
    return { success: true, data: [] }
  }

  // ── 5. Profile Map (For replacing UUIDs with Names) ───────────────────────
  let profileMap = new Map<string, string>()
  if (xAxisColumn === 'owner_id' || subGroupByColumn === 'owner_id') {
    const { data: profiles } = await supabase.from('profiles').select('id, full_name')
    if (profiles) {
      profileMap = new Map((profiles as any[]).map(p => [p.id, p.full_name]))
    }
  }

  const formatCategorical = (val: any, col: string) => {
    if (!val || val === 'غير محدد' || val === 'null') return 'غير محدد'
    if (col === 'owner_id') return profileMap.get(String(val)) || 'مستخدم غير معروف'
    return String(val)
  }

  // ── 6. Reshape Data for Recharts ──────────────────────────────────────────
  
  if (subGroupByColumn) {
    // 2D Stacked Data
    const aggregates: Record<string, Record<string, number>> = {}
    const allKeys = new Set<string>()

    for (const row of dataArray) {
      const xValue = formatCategorical(row.x, xAxisColumn)
      const subValue = formatCategorical(row.sub, subGroupByColumn)
      allKeys.add(subValue)

      const yValue = Number(row.y) || 0

      if (!aggregates[xValue]) aggregates[xValue] = {}
      aggregates[xValue][subValue] = Number(yValue.toFixed(2))
    }

    const keysArray = Array.from(allKeys)
    const resultData: ChartDataPoint[] = Object.entries(aggregates).map(([x, subData]) => {
      const point: ChartDataPoint = { x }
      let totalForSort = 0
      
      for (const key of keysArray) {
        const val = subData[key] || 0
        point[key] = val
        totalForSort += val
      }
      point['_sortTotal'] = totalForSort
      return point
    }).sort((a, b) => b['_sortTotal'] - a['_sortTotal'])
    
    resultData.forEach(d => delete d['_sortTotal'])

    return { success: true, data: resultData, keys: keysArray }

  } else {
    // 1D Data (Standard)
    const resultData: ChartDataPoint[] = dataArray.map((row) => {
      return {
        x: formatCategorical(row.x, xAxisColumn),
        y: Number((Number(row.y) || 0).toFixed(2))
      }
    }).sort((a, b) => (b.y || 0) - (a.y || 0))

    return { success: true, data: resultData }
  }
}

export async function debugPermissions() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  const { data: scopeAll } = await (supabase.rpc as any)('has_permission', { req_permission: 'scope_all' })
  const { data: viewAll } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_all_clients' })
  const { data: viewReports } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_reports' })
  const { data: scopeIds } = await (supabase.rpc as any)('get_users_in_my_scope', { p_user_id: user.id })
  
  return {
    profile,
    scopeAll,
    viewAll,
    viewReports,
    scopeIds
  }
}

import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export async function saveDashboardConfig(configs: any[]) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Unauthorized' }

  // Bypass RLS because standard users no longer have UPDATE permission on the profiles table
  const adminClient = (await getTenantAdmin()).admin as any

  const { error } = await adminClient
    .from('profiles')
    .update({ dashboard_config: configs })
    .eq('id', user.id)

  if (error) {
    console.error('Failed to save dashboard config:', error)
    return { success: false, error: 'Failed to save config' }
  }

  revalidatePath('/reports')
  return { success: true }
}
