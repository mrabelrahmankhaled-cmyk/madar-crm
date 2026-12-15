'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts'
import { Activity, Users, Target, Clock, Plus, Trash2, X, BarChart3, LineChart as LineChartIcon, AreaChart as AreaChartIcon, PieChart as PieChartIcon, Target as DonutIcon, Phone, TrendingUp, RefreshCw } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ar } from 'date-fns/locale'
import { generateDynamicChartData, saveDashboardConfig, type ChartDataPoint, type DynamicChartResult } from '@/app/actions/reports'
import { useRouter } from 'next/navigation'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface ActivityFeedItem {
  id: string
  action: string
  entity: string
  created_at: string
  user_id: string
  profiles?: { full_name: string } | null
}


interface EmployeePerformance {
  id: string
  name: string
  calls: number
  whatsapp: number
  assignedLeads: number
}

interface ReportsClientProps {
  kpis: {
    totalLeads: number
    totalUsers: number
    weeklyActions: number
    totalCalls: number
  }
  systemFields: { field_name: string; field_label: string; field_type: string }[]
  employeePerformance: EmployeePerformance[]
  currentPeriod: string
  userRole?: string
  initialConfigs: ChartConfig[]
  /** Widget data computed on the server with the page, keyed by widget id. */
  initialChartResults?: Record<string, DynamicChartResult>
  profilesHierarchy: any[]
  currentCountry: string
  currentBranch: string
  currentTeam: string
  currentEmployee: string
  filteredIds: string[]
  currentUserScope?: {
    scope_level: string
    country_id: string | null
    branch_id: string | null
    team_id: string | null
    id: string
  }
}

type ChartType = 'BAR' | 'LINE' | 'AREA' | 'PIE' | 'DONUT'

interface ChartConfig {
  id: string
  title: string
  xAxis: string
  yAxis: string
  operation: 'COUNT' | 'SUM' | 'AVG'
  type: ChartType
  subGroupByColumn?: string
  dateFilter?: 'ALL' | 'TODAY' | 'YESTERDAY' | 'TOMORROW' | 'THIS_WEEK' | 'THIS_MONTH'
  dateColumn?: string
  ownerFilter?: 'ALL' | 'MINE'
  ownerIds?: string[]
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
// Madar chart palette: primary first, then high-contrast hues readable on white
const COLORS = ['#059669', '#2563EB', '#D97706', '#DC2626', '#7C3AED', '#0891B2', '#DB2777']

const AVAILABLE_X_FIELDS = [
  { id: 'lead_status', label: 'حالة العميل (Status)' },
  { id: 'lead_source', label: 'مصدر العميل (Source)' },
  { id: 'owner_id', label: 'الموظف المسؤول (Owner)' },
  { id: 'created_at', label: 'تاريخ الإنشاء' },
]

const AVAILABLE_Y_FIELDS = [
  { id: 'id', label: 'عدد العملاء (لعملية العدد COUNT)' },
]

const actionTranslations: Record<string, string> = {
  CREATE: 'بإنشاء', UPDATE: 'بتعديل', DELETE: 'بحذف', IMPORT: 'باستيراد', EXPORT: 'بتصدير',
}

const entityTranslations: Record<string, string> = {
  LEAD: 'العميل', LEADS: 'العملاء', PROFILE: 'ملف المستخدم', ROLE: 'صلاحية', NOTE: 'ملاحظة',
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-Component: CustomTooltip
// ─────────────────────────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const filteredPayload = payload.filter((entry: any) => entry.value > 0)

    if (filteredPayload.length === 0) return null

    return (
      <div className="bg-canvas border border-line p-3 rounded-lg shadow-xl" style={{ direction: 'rtl' }}>
        <p className="text-ink font-semibold mb-2 text-sm">{label}</p>
        <div className="flex flex-col gap-1.5">
          {filteredPayload.map((entry: any, index: number) => (
            <div key={`item-${index}`} className="flex items-center gap-2 text-xs">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }}></span>
              <span style={{ color: entry.color }}>{entry.name}:</span>
              <span className="text-ink font-medium">{entry.value}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }
  return null
}

const renderCustomizedLabel = ({ percent, value }: any) => {
  if (percent < 0.05) return null
  return `${value} (${(percent * 100).toFixed(0)}%)`
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-Component: DynamicWidget
// ─────────────────────────────────────────────────────────────────────────────
function DynamicWidget({ config, initialResult, onRemove }: {
  config: ChartConfig
  /** Data the server computed with the page; when present no request is made on mount. */
  initialResult?: DynamicChartResult
  onRemove: (id: string) => void
}) {
  const [data, setData] = useState<ChartDataPoint[]>(initialResult?.success ? initialResult.data : [])
  const [keys, setKeys] = useState<string[]>(initialResult?.success ? initialResult.keys ?? [] : [])
  const [loading, setLoading] = useState(!initialResult)
  const [error, setError] = useState(initialResult && !initialResult.success ? initialResult.error : '')
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(initialResult ? new Date() : null)

  // Settings this widget's data belongs to. Data from the server counts as
  // already fetched for the current settings, so nothing is requested on load;
  // a fetch happens only when the settings change on the client (or on refresh).
  const settingsKey = JSON.stringify([config.xAxis, config.yAxis, config.operation, config.subGroupByColumn,
    config.dateFilter, config.dateColumn, config.ownerFilter, [...(config.ownerIds ?? [])].sort()])
  const loadedFor = useRef<string | null>(initialResult ? settingsKey : null)

  // New server data (e.g. after changing the period / team filters).
  useEffect(() => {
    if (!initialResult) return
    if (initialResult.success) {
      setData(initialResult.data)
      setKeys(initialResult.keys ?? [])
      setError('')
    } else {
      setError(initialResult.error)
    }
    setLoading(false)
    setLastFetchedAt(new Date())
    loadedFor.current = settingsKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialResult])

  const fetchReportData = async (forceRefresh = false) => {
    const ownerIdsString = config.ownerIds ? [...config.ownerIds].sort().join(',') : ''
    const cacheKey = `report_cache_${config.id}_${config.xAxis}_${config.yAxis}_${config.operation}_${config.subGroupByColumn}_${config.dateFilter}_${config.dateColumn}_${config.ownerFilter}_${ownerIdsString}`

    if (!forceRefresh) {
      const cachedString = sessionStorage.getItem(cacheKey)
      if (cachedString) {
        try {
          const cached = JSON.parse(cachedString)
          const age = Date.now() - cached.timestamp
          if (age < 15 * 60 * 1000) { // 15 mins
            setData(cached.data)
            if (cached.keys) setKeys(cached.keys)
            setLastFetchedAt(new Date(cached.timestamp))
            setLoading(false)
            return
          }
        } catch (e) {
          // ignore parsing error
        }
      }
    }

    setLoading(true)
    setError('')
    try {
      const res = await generateDynamicChartData('leads', config.xAxis, config.yAxis, config.operation, {
        subGroupByColumn: config.subGroupByColumn,
        dateFilter: config.dateFilter,
        dateColumn: config.dateColumn,
        ownerFilter: config.ownerFilter,
        ownerIds: config.ownerIds
      })

      if (res.success) {
        setData(res.data)
        if (res.keys) setKeys(res.keys)
        const now = new Date()
        setLastFetchedAt(now)
        sessionStorage.setItem(cacheKey, JSON.stringify({
          data: res.data,
          keys: res.keys,
          timestamp: now.getTime()
        }))
      } else {
        setError(res.error)
      }
    } catch (err: any) {
      setError(err.message || 'حدث خطأ غير متوقع.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (loadedFor.current === settingsKey) return
    loadedFor.current = settingsKey
    fetchReportData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey])

  const hasData = data.length > 0 && data.some(d => Object.keys(d).some(k => k !== 'x' && d[k] > 0))

  return (
    <div className="relative flex flex-col rounded-2xl border border-line bg-surface p-6 shadow-xl group hover:z-50 transition-all">
      <div className="mb-6 flex items-center justify-between">
        <h2 className="text-lg font-bold text-ink">{config.title}</h2>
        <div className="flex items-center gap-3">
          {lastFetchedAt && (
            <span className="text-xs text-muted opacity-0 transition-opacity group-hover:opacity-100">
              آخر تحديث: {lastFetchedAt.toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            onClick={() => fetchReportData(true)}
            disabled={loading}
            className="opacity-0 transition-opacity group-hover:opacity-100 rounded-lg p-2 text-muted hover:bg-primary-soft hover:text-primary-ink disabled:opacity-50"
            title="تحديث البيانات"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            onClick={() => onRemove(config.id)}
            className="opacity-0 transition-opacity group-hover:opacity-100 rounded-lg p-2 text-muted hover:bg-red-500/10 hover:text-red-700"
            title="حذف التقرير"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="w-full flex-1" dir="ltr" style={{ minHeight: '300px' }}>
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted">
            جاري جلب البيانات...
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center text-sm text-red-700">
            {error}
          </div>
        ) : !hasData ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-500">
            لا توجد بيانات كافية لعرض هذا الرسم.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            {config.type === 'PIE' || config.type === 'DONUT' ? (
              <PieChart margin={{ top: 20, right: 30, bottom: 20, left: 30 }}>
                <Pie
                  data={data}
                  cx="50%" cy="50%"
                  innerRadius={config.type === 'DONUT' ? 45 : 0}
                  outerRadius={65}
                  paddingAngle={data.length > 1 ? 5 : 0}
                  dataKey={keys.length > 0 ? keys[0] : "y"}
                  nameKey="x"
                  label={renderCustomizedLabel}
                  labelLine={false}
                >
                  {data.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
              </PieChart>
            ) : config.type === 'LINE' ? (
              <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
                <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                {keys.length > 0 ? (
                  keys.map((k, i) => (
                    <Line key={k} type="monotone" dataKey={k} name={k} stroke={COLORS[i % COLORS.length]} strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                  ))
                ) : (
                  <Line type="monotone" dataKey="y" name="القيمة" stroke="#059669" strokeWidth={3} dot={{ fill: '#059669', r: 4 }} activeDot={{ r: 6 }} />
                )}
              </LineChart>
            ) : config.type === 'AREA' ? (
              <AreaChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
                <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                {keys.length > 0 ? (
                  keys.map((k, i) => (
                    <Area key={k} type="monotone" dataKey={k} name={k} stackId="a" stroke={COLORS[i % COLORS.length]} fill={COLORS[i % COLORS.length]} fillOpacity={0.6} />
                  ))
                ) : (
                  <Area type="monotone" dataKey="y" name="القيمة" stroke="#2563EB" strokeWidth={2} fillOpacity={0.4} fill="#2563EB" />
                )}
              </AreaChart>
            ) : (
              <BarChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
                <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} allowDecimals={false} />
                <Tooltip content={<CustomTooltip />} />
                {keys.length > 0 ? (
                  keys.map((k, i) => (
                    <Bar key={k} dataKey={k} name={k} stackId="a" fill={COLORS[i % COLORS.length]} />
                  ))
                ) : (
                  <Bar dataKey="y" name="القيمة" fill="#059669" radius={[4, 4, 0, 0]}>
                    {data.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Bar>
                )}
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function ReportsClient({
  kpis, systemFields, employeePerformance, currentPeriod, userRole, initialConfigs, initialChartResults,
  profilesHierarchy, currentCountry, currentBranch, currentTeam, currentEmployee, filteredIds, currentUserScope
}: ReportsClientProps) {
  const router = useRouter()

  // Extract unique hierarchy items for filters
  const uniqueCountries = new Map()
  const uniqueBranches = new Map()
  const uniqueTeams = new Map()
  const uniqueEmployees = new Map()

  profilesHierarchy.forEach(p => {
    const t = Array.isArray(p.teams) ? p.teams[0] : p.teams
    const b = t ? (Array.isArray(t.branches) ? t.branches[0] : t.branches) : null
    const c = b ? (Array.isArray(b.countries) ? b.countries[0] : b.countries) : null

    if (c) uniqueCountries.set(c.id, c)
    if (b && (currentCountry === 'ALL' || currentCountry === c?.id)) uniqueBranches.set(b.id, b)
    if (t && (currentBranch === 'ALL' || currentBranch === b?.id) && (currentCountry === 'ALL' || currentCountry === c?.id)) uniqueTeams.set(t.id, t)
    if ((currentTeam === 'ALL' || currentTeam === t?.id) && (currentBranch === 'ALL' || currentBranch === b?.id) && (currentCountry === 'ALL' || currentCountry === c?.id)) uniqueEmployees.set(p.id, p)
  })

  const updateFilters = (key: string, value: string) => {
    const params = new URLSearchParams(window.location.search)
    params.set(key, value)
    if (key === 'country') { params.delete('branch'); params.delete('team'); params.delete('employee') }
    if (key === 'branch') { params.delete('team'); params.delete('employee') }
    if (key === 'team') { params.delete('employee') }
    router.push(`/reports?${params.toString()}`)
  }

  // Default MVP configs for V4 (used if DB config is empty/null)
  const defaultConfigs: ChartConfig[] = [
    { id: '1', title: 'توزيع حالات العملاء للموظفين', xAxis: 'owner_id', yAxis: 'id', subGroupByColumn: 'lead_status', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' },
    { id: '2', title: 'مصادر العملاء', xAxis: 'lead_source', yAxis: 'id', operation: 'COUNT', type: 'DONUT', dateFilter: 'ALL', dateColumn: 'created_at' },
    { id: '3', title: 'توزيع العملاء على الموظفين', xAxis: 'owner_id', yAxis: 'id', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' },
    { id: '4', title: 'عدد العملاء بناء على الحالة', xAxis: 'lead_status', yAxis: 'id', operation: 'COUNT', type: 'BAR', dateFilter: 'ALL', dateColumn: 'created_at' }
  ]

  const [configs, setConfigs] = useState<ChartConfig[]>(() => {
    return (initialConfigs && initialConfigs.length > 0) ? initialConfigs : defaultConfigs
  })

  const [isModalOpen, setIsModalOpen] = useState(false)

  // Compute dynamic fields
  const dynamicXFields = [
    ...AVAILABLE_X_FIELDS,
    ...systemFields.map(f => ({
      id: `custom.${f.field_name}`,
      label: `${f.field_label} (مخصص)`
    }))
  ]

  const dynamicYFields = [
    ...AVAILABLE_Y_FIELDS,
    ...systemFields
      .filter(f => ['NUMBER', 'DECIMAL', 'CURRENCY', 'LONG_INT', 'PERCENTAGE'].includes(f.field_type))
      .map(f => ({
        id: `custom.${f.field_name}`,
        label: `${f.field_label} (مخصص)`
      }))
  ]

  // Form State
  const [newTitle, setNewTitle] = useState('')
  const [newXAxis, setNewXAxis] = useState(dynamicXFields[0]?.id || '')
  const [newYAxis, setNewYAxis] = useState(dynamicYFields[0]?.id || '')
  const [newOperation, setNewOperation] = useState<'COUNT' | 'SUM' | 'AVG'>('COUNT')
  const [newType, setNewType] = useState<ChartType>('BAR')
  const [newSubGroup, setNewSubGroup] = useState('')
  const [newDateFilter, setNewDateFilter] = useState<'ALL' | 'TODAY' | 'YESTERDAY' | 'TOMORROW' | 'THIS_WEEK' | 'THIS_MONTH'>('ALL')
  const [newDateColumn, setNewDateColumn] = useState('created_at')
  const [newOwnerFilter, setNewOwnerFilter] = useState<'ALL' | 'MINE'>('ALL')

  useEffect(() => {
    // If DB config was empty, save the defaults immediately in background
    if (!initialConfigs || initialConfigs.length === 0) {
      saveDashboardConfig(defaultConfigs)
    }
  }, [])

  const saveConfigs = (newConfigs: ChartConfig[]) => {
    setConfigs(newConfigs)
    // Async background save
    saveDashboardConfig(newConfigs).catch(e => console.error(e))
  }

  const handleAddWidget = () => {
    if (!newTitle.trim()) return alert('الرجاء إدخال عنوان التقرير')
    const newConfig: ChartConfig = {
      id: Date.now().toString(),
      title: newTitle,
      xAxis: newXAxis,
      yAxis: newYAxis,
      operation: newOperation,
      type: newType,
      subGroupByColumn: newSubGroup || undefined,
      dateFilter: newDateFilter,
      dateColumn: newDateColumn,
      ownerFilter: newOwnerFilter
    }
    saveConfigs([...configs, newConfig])
    setIsModalOpen(false)
    setNewTitle('')
  }

  const handleRemoveWidget = (id: string) => {
    if (confirm('هل أنت متأكد من حذف هذا التقرير من لوحتك؟')) {
      saveConfigs(configs.filter(c => c.id !== id))
    }
  }

  return (
    <div className="min-h-screen bg-canvas pb-12">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">

        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="mb-8 flex flex-col items-start gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-ink">التقارير والإحصائيات</h1>
            <p className="mt-1 text-sm text-muted">لوحة قيادة تفاعلية. يمكنك بناء تقاريرك الخاصة بحرية تامة.</p>
          </div>
          <div className="flex w-full flex-col items-start gap-4 sm:flex-row sm:items-center lg:w-auto">
            <div className="flex flex-wrap items-center gap-2">
              {uniqueCountries.size > 0 && (
                <select 
                  value={currentUserScope?.scope_level !== 'ALL' ? (currentUserScope?.country_id || 'ALL') : currentCountry} 
                  onChange={e => updateFilters('country', e.target.value)} 
                  disabled={currentUserScope?.scope_level !== 'ALL'}
                  className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="ALL">جميع الدول</option>
                  {Array.from(uniqueCountries.values()).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              {uniqueBranches.size > 0 && (
                <select 
                  value={(currentUserScope?.scope_level !== 'ALL' && currentUserScope?.scope_level !== 'COUNTRY') ? (currentUserScope?.branch_id || 'ALL') : currentBranch} 
                  onChange={e => updateFilters('branch', e.target.value)} 
                  disabled={currentUserScope?.scope_level !== 'ALL' && currentUserScope?.scope_level !== 'COUNTRY'}
                  className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="ALL">جميع الفروع</option>
                  {Array.from(uniqueBranches.values()).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
              {uniqueTeams.size > 0 && (
                <select 
                  value={(currentUserScope?.scope_level === 'TEAM' || currentUserScope?.scope_level === 'OWN') ? (currentUserScope?.team_id || 'ALL') : currentTeam} 
                  onChange={e => updateFilters('team', e.target.value)} 
                  disabled={currentUserScope?.scope_level === 'TEAM' || currentUserScope?.scope_level === 'OWN'}
                  className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="ALL">جميع الفرق</option>
                  {Array.from(uniqueTeams.values()).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              {uniqueEmployees.size > 0 && (
                <select 
                  value={currentUserScope?.scope_level === 'OWN' ? currentUserScope?.id : currentEmployee} 
                  onChange={e => updateFilters('employee', e.target.value)} 
                  disabled={currentUserScope?.scope_level === 'OWN'}
                  className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="ALL">جميع الموظفين</option>
                  {Array.from(uniqueEmployees.values()).map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              )}
            </div>

            <div className="flex w-full flex-wrap items-center gap-1 rounded-xl bg-surface p-1 shadow-xl ring-1 ring-line sm:w-auto">
              {[
                { value: 'TODAY', label: 'اليوم' },
                { value: 'THIS_WEEK', label: 'هذا الأسبوع' },
                { value: 'THIS_MONTH', label: 'هذا الشهر' },
                { value: 'ALL', label: 'الكل' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => updateFilters('period', opt.value)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-center text-sm font-bold transition-all ${currentPeriod === opt.value
                      ? 'bg-primary-solid text-white shadow-md'
                      : 'text-muted hover:bg-zinc-100 hover:text-ink'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="flex w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-zinc-100 px-4 py-2 font-bold text-ink shadow-xl ring-1 ring-line transition-all hover:bg-zinc-200 active:scale-95 sm:w-auto"
            >
              <Plus size={18} />
              إضافة تقرير
            </button>
          </div>
        </div>

        {/* ── Operational Reports Shortcuts ──────────────────────────── */}
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2" dir="rtl">
          <Link prefetch={false}
            href="/reports/calls"
            className="group flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-xl transition-all hover:border-primary-border hover:bg-zinc-100"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink ring-1 ring-primary/20 transition group-hover:bg-primary-soft">
              <Phone size={22} strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-bold text-ink group-hover:text-primary-ink transition">مكالمات الفريق اليوم</p>
              <p className="mt-0.5 text-sm text-muted">سجل المكالمات ونتائجها (متصل/لم يرد/مشغول)</p>
            </div>
          </Link>

          <Link prefetch={false}
            href="/reports/status-updates"
            className="group flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-xl transition-all hover:border-indigo-500/30 hover:bg-zinc-100"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 transition group-hover:bg-indigo-500/20">
              <TrendingUp size={22} strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-bold text-ink group-hover:text-indigo-700 transition">تحديثات حالات العملاء اليوم</p>
              <p className="mt-0.5 text-sm text-muted">جميع العملاء الذين تغيّرت حالتهم اليوم</p>
            </div>
          </Link>
        </div>

        {/* ── KPI Cards ─────────────────────────────────────────────────── */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary-ink ring-1 ring-primary/20">
              <Target size={28} strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm text-muted">إجمالي العملاء</p>
              <p className="text-3xl font-bold text-ink">{kpis.totalLeads.toLocaleString('en-US')}</p>
            </div>
          </div>
          {currentUserScope?.scope_level !== 'OWN' && (
            <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-6 shadow-xl">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20">
                <Users size={28} strokeWidth={1.5} />
              </div>
              <div>
                <p className="text-sm text-muted">فريق العمل</p>
                <p className="text-3xl font-bold text-ink">{kpis.totalUsers.toLocaleString('en-US')}</p>
              </div>
            </div>
          )}
          <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-6 shadow-xl relative overflow-hidden">
            <div className="absolute inset-0 bg-blue-500/5 opacity-50 blur-xl rounded-full"></div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-700 ring-1 ring-blue-500/20 relative z-10">
              <Phone size={28} strokeWidth={1.5} />
            </div>
            <div className="relative z-10">
              <p className="text-sm text-muted">إجمالي المكالمات</p>
              <p className="text-3xl font-bold text-ink">{kpis.totalCalls.toLocaleString('en-US')}</p>
            </div>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20">
              <Activity size={28} strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm text-muted">النشاطات الإجمالية</p>
              <p className="text-3xl font-bold text-ink">{kpis.weeklyActions.toLocaleString('en-US')}</p>
            </div>
          </div>
        </div>

        {/* ── Employee Performance Leaderboard ────────────────────────────── */}
        <div className="mb-8 rounded-2xl border border-line bg-surface p-6 shadow-xl overflow-hidden">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-primary-ink">
              <BarChart3 size={16} />
            </div>
            <h2 className="text-lg font-bold text-ink">أداء الموظفين</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-canvas/40">
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">الموظف</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-blue-700">المكالمات الهاتفية</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-[#128C7E]">محادثات واتساب</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-primary-ink">العملاء المستلمين</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {employeePerformance.length > 0 ? (
                  employeePerformance.map((emp) => (
                    <tr
                      key={emp.id}
                      onClick={() => router.push(`/reports/agent/${emp.id}`)}
                      className="cursor-pointer transition-colors hover:bg-zinc-100 hover:bg-zinc-200"
                      title="عرض تفاصيل عمل الموظف اليوم"
                    >
                      <td className="px-6 py-4 font-bold text-ink">{emp.name}</td>
                      <td className="px-6 py-4 font-mono text-lg text-zinc-700">{emp.calls}</td>
                      <td className="px-6 py-4 font-mono text-lg text-zinc-700">{emp.whatsapp}</td>
                      <td className="px-6 py-4 font-mono text-lg text-zinc-700">{emp.assignedLeads}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-zinc-500">
                      لا توجد بيانات متاحة لهذا النطاق الزمني.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Dynamic Widgets Grid ──────────────────────────────────────── */}
        {configs.length > 0 ? (
          <div className="mb-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
            {configs.map(c => (
              <DynamicWidget key={c.id} config={{ ...c, ownerIds: filteredIds }} initialResult={initialChartResults?.[c.id]} onRemove={handleRemoveWidget} />
            ))}
          </div>
        ) : (
          <div className="mb-8 rounded-2xl border border-dashed border-line bg-surface/50 p-12 text-center shadow-xl">
            <BarChart3 size={48} className="mx-auto mb-4 text-zinc-500 opacity-50" />
            <h3 className="text-lg font-bold text-ink">لوحة التقارير فارغة</h3>
            <p className="mt-2 text-sm text-muted">انقر على "إضافة تقرير جديد" لبدء بناء لوحة القيادة الخاصة بك.</p>
          </div>
        )}

      </div>

      {/* ── Widget Builder Modal ────────────────────────────────────────── */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-xl font-bold text-ink">إضافة تقرير جديد</h2>
              <button onClick={() => setIsModalOpen(false)} className="rounded-lg p-2 text-muted hover:bg-zinc-100 hover:text-ink">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">عنوان التقرير</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  placeholder="مثال: تحليل العملاء حسب المصدر"
                  className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">المحور الأفقي (X)</label>
                  <select
                    value={newXAxis}
                    onChange={e => setNewXAxis(e.target.value)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {dynamicXFields.map(f => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">التصنيف الفرعي (اختياري)</label>
                  <select
                    value={newSubGroup}
                    onChange={e => setNewSubGroup(e.target.value)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="">بدون تصنيف</option>
                    {dynamicXFields.map(f => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">المحور الرأسي (Y)</label>
                  <select
                    value={newYAxis}
                    onChange={e => setNewYAxis(e.target.value)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {dynamicYFields.map(f => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">العملية الحسابية (Operation)</label>
                  <select
                    value={newOperation}
                    onChange={e => setNewOperation(e.target.value as any)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="COUNT">العدد (Count)</option>
                    <option value="SUM">المجموع (Sum)</option>
                    <option value="AVG">المتوسط (Average)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">الفلتر الزمني</label>
                  <select
                    value={newDateFilter}
                    onChange={e => setNewDateFilter(e.target.value as any)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="ALL">كل الأوقات</option>
                    <option value="TODAY">اليوم</option>
                    <option value="YESTERDAY">الأمس</option>
                    <option value="TOMORROW">غداً</option>
                    <option value="THIS_WEEK">هذا الأسبوع</option>
                    <option value="THIS_MONTH">هذا الشهر</option>
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">حقل التاريخ</label>
                  <select
                    value={newDateColumn}
                    onChange={e => setNewDateColumn(e.target.value)}
                    className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="created_at">تاريخ الإنشاء</option>
                    <option value="last_contact_date">تاريخ آخر تواصل</option>
                    <option value="next_followup_date">تاريخ المتابعة</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">صلاحية العرض (الملكية)</label>
                <select
                  value={newOwnerFilter}
                  onChange={e => setNewOwnerFilter(e.target.value as any)}
                  className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="ALL">جميع العملاء</option>
                  <option value="MINE">عملائي فقط</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">نوع الرسم البياني</label>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  <button
                    onClick={() => setNewType('PIE')}
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-2 transition-all ${newType === 'PIE' ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line bg-canvas/50 text-muted hover:bg-zinc-100'}`}
                  >
                    <PieChartIcon size={20} />
                    <span className="text-xs font-medium">دائري (Pie)</span>
                  </button>
                  <button
                    onClick={() => setNewType('DONUT')}
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-2 transition-all ${newType === 'DONUT' ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line bg-canvas/50 text-muted hover:bg-zinc-100'}`}
                  >
                    <DonutIcon size={20} />
                    <span className="text-xs font-medium">مجوف (Donut)</span>
                  </button>
                  <button
                    onClick={() => setNewType('BAR')}
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-2 transition-all ${newType === 'BAR' ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line bg-canvas/50 text-muted hover:bg-zinc-100'}`}
                  >
                    <BarChart3 size={20} />
                    <span className="text-xs font-medium">شريطي (Bar)</span>
                  </button>
                  <button
                    onClick={() => setNewType('LINE')}
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-2 transition-all ${newType === 'LINE' ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line bg-canvas/50 text-muted hover:bg-zinc-100'}`}
                  >
                    <LineChartIcon size={20} />
                    <span className="text-xs font-medium">خطي (Line)</span>
                  </button>
                  <button
                    onClick={() => setNewType('AREA')}
                    className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-2 transition-all ${newType === 'AREA' ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line bg-canvas/50 text-muted hover:bg-zinc-100'}`}
                  >
                    <AreaChartIcon size={20} />
                    <span className="text-xs font-medium">مساحي (Area)</span>
                  </button>
                </div>
              </div>

              <button
                onClick={handleAddWidget}
                className="mt-4 w-full rounded-xl bg-primary-solid py-3 font-bold text-white shadow-sm transition-all hover:bg-primary-solid-hover active:scale-95"
              >
                إنشاء التقرير
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
