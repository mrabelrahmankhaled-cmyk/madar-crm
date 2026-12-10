'use client'

import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Activity, Search, Filter, Eye, X, ChevronRight, ChevronLeft, ArrowLeft, ChevronDown, Check } from 'lucide-react'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

type AuditLog = {
  id: string
  table_name: string
  record_id: string
  action: string
  old_data: Record<string, any> | null
  new_data: Record<string, any> | null
  user_id: string | null
  user_name: string | null
  ip_address: string | null
  created_at: string
}

const FIELD_LABELS: Record<string, string> = {
  lead_name: 'اسم العميل',
  lead_status: 'حالة العميل',
  unified_phone: 'رقم الهاتف',
  lead_source: 'المصدر',
  owner_id: 'مسؤول المبيعات',
  branch_id: 'الفرع',
  country_id: 'الدولة',
  company_id: 'الشركة',
  is_active: 'نشط',
  full_name: 'الاسم الكامل',
  role: 'الدور',
  email: 'البريد الإلكتروني',
  team_id: 'الفريق',
  dynamic_role_id: 'الدور الديناميكي',
  name: 'الاسم',
  code: 'الرمز',
  scope_level: 'نطاق الصلاحيات',
  description: 'الوصف',
  is_granted: 'ممنوح',
  is_read: 'تمت القراءة',
  created_at: 'تاريخ الإنشاء',
  updated_at: 'تاريخ التحديث',
  deleted_at: 'تاريخ الحذف',
  last_contact_date: 'آخر تواصل',
  account_type: 'نوع الحساب',
  content: 'المحتوى (ملاحظة/رسالة)',
  title: 'العنوان',
  status: 'الحالة',
  priority: 'الأولوية',
  due_date: 'تاريخ الاستحقاق',
  call_result: 'نتيجة المكالمة',
  called_by: 'بواسطة (المتصل)',
  lead_id: 'معرف العميل',
}

const IGNORED_FIELDS = ['id', 'batch_id', 'import_batch_id', 'created_at', 'updated_at']

const isUUID = (str: string) => {
  return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)
}

const formatValue = (val: any, profiles: { id: string; full_name: string }[] = [], mappings: Record<string, string> = {}) => {
  if (val === null || val === undefined || val === '') return 'فارغ'
  if (typeof val === 'boolean') return val ? 'نعم' : 'لا'
  if (typeof val === 'object') return JSON.stringify(val)
  
  const str = String(val)
  if (isUUID(str)) {
    if (mappings[str]) return mappings[str]
    const profile = profiles.find(p => p.id === str)
    if (profile) return profile.full_name
    return 'تغيير في المعرف'
  }
  
  return str
}

const getDifferences = (oldData: any, newData: any, action: string) => {
  const changes: { field: string, oldVal: any, newVal: any }[] = []
  
  const extractChanges = (oldObj: any, newObj: any, prefix = '') => {
    const allKeys = new Set([...Object.keys(oldObj || {}), ...Object.keys(newObj || {})])
    
    allKeys.forEach(key => {
      if (!prefix && IGNORED_FIELDS.includes(key)) return
      
      const o = (oldObj || {})[key]
      const n = (newObj || {})[key]
      
      if (key === 'custom_data') {
        extractChanges(o || {}, n || {}, 'حقل مخصص: ')
        return
      }
      
      if (JSON.stringify(o) !== JSON.stringify(n)) {
        if (action === 'DELETE' && o !== null && o !== '') {
          changes.push({ field: prefix + key, oldVal: o, newVal: null })
        } else if ((action === 'CREATE' || action === 'INSERT') && n !== null && n !== '') {
          changes.push({ field: prefix + key, oldVal: null, newVal: n })
        } else if (action === 'UPDATE') {
          changes.push({ field: prefix + key, oldVal: o, newVal: n })
        }
      }
    })
  }

  extractChanges(oldData, newData)
  return changes
}


interface Props {
  initialLogs: AuditLog[]
  totalCount: number
  currentPage: number
  limit: number
  initialFilters: {
    tableName?: string
    action?: string
    userName?: string
    date?: string
  }
  profiles?: { id: string; full_name: string }[]
  mappings?: Record<string, string>
}

export default function AuditLogClient({ initialLogs, totalCount, currentPage, limit, initialFilters, profiles = [], mappings = {} }: Props) {
  const router = useRouter()
  const searchParams = useSearchParams()
  
  const [filters, setFilters] = useState(initialFilters)
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null)
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false)
  const [userSearchQuery, setUserSearchQuery] = useState('')

  const filteredProfiles = profiles.filter(p => 
    p.full_name.toLowerCase().includes(userSearchQuery.toLowerCase())
  )

  const handleFilterChange = (key: keyof typeof initialFilters, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value || undefined }))
  }

  const applyFilters = () => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', '1') // Reset to page 1 on new filter
    
    if (filters.tableName) params.set('table', filters.tableName)
    else params.delete('table')
    
    if (filters.action) params.set('action', filters.action)
    else params.delete('action')
    
    if (filters.userName) params.set('user', filters.userName)
    else params.delete('user')
    
    if (filters.date) params.set('date', filters.date)
    else params.delete('date')
    
    router.push(`?${params.toString()}`)
  }

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', newPage.toString())
    router.push(`?${params.toString()}`)
  }

  const totalPages = Math.ceil(totalCount / limit)

  const getActionBadge = (action: string) => {
    switch (action) {
      case 'INSERT': return <span className="px-2 py-1 text-[10px] font-bold rounded-md bg-emerald-500/20 text-emerald-700 border border-emerald-500/30">إضافة</span>
      case 'UPDATE': return <span className="px-2 py-1 text-[10px] font-bold rounded-md bg-amber-500/20 text-amber-700 border border-amber-500/30">تعديل</span>
      case 'DELETE': return <span className="px-2 py-1 text-[10px] font-bold rounded-md bg-red-500/20 text-red-700 border border-red-500/30">حذف</span>
      default: return <span className="px-2 py-1 text-[10px] font-bold rounded-md bg-zinc-500/20 text-muted border border-zinc-500/30">{action}</span>
    }
  }

  const getRecordName = (log: AuditLog) => {
    const data = (log.new_data || log.old_data || {}) as Record<string, any>
    return data.lead_name || data.full_name || data.name || data.title || null
  }

  const formatJson = (data: any) => {
    if (!data) return 'null'
    return JSON.stringify(data, null, 2)
  }

  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-7xl">
        
        {/* Header */}
        <header className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/15 ring-1 ring-cyan-500/30">
              <Activity size={24} className="text-cyan-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">سجل تدقيق النظام (Audit Logs)</h1>
              <p className="text-sm text-muted">تتبع كافة التغييرات والأحداث على مستوى قاعدة البيانات</p>
            </div>
          </div>
        </header>

        {/* Filters */}
        <div className="mb-6 grid grid-cols-1 md:grid-cols-5 gap-4 p-4 rounded-xl bg-surface border border-line shadow-lg">
          {/* User Combobox */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
              className="flex w-full items-center justify-between rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            >
              <span className="truncate">
                {filters.userName || 'البحث باسم المستخدم...'}
              </span>
              <ChevronDown size={16} className="text-zinc-500 shrink-0 ml-1" />
            </button>

            {isUserDropdownOpen && (
              <div className="absolute top-full z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-line bg-surface shadow-xl">
                <div className="sticky top-0 bg-surface p-2 border-b border-line">
                  <div className="relative">
                    <Search className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500" size={14} />
                    <input
                      type="text"
                      className="w-full rounded-md border border-line bg-canvas py-1.5 pl-2 pr-8 text-sm text-ink focus:border-primary focus:outline-none"
                      placeholder="ابحث..."
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                </div>
                <div className="p-1">
                  <button
                    onClick={() => {
                      handleFilterChange('userName', '')
                      setIsUserDropdownOpen(false)
                      setUserSearchQuery('')
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm text-ink hover:bg-canvas ${
                      !filters.userName ? 'bg-cyan-500/20 text-cyan-700' : ''
                    }`}
                  >
                    الكل
                    {!filters.userName && <Check size={14} />}
                  </button>
                  {filteredProfiles.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        handleFilterChange('userName', p.full_name)
                        setIsUserDropdownOpen(false)
                        setUserSearchQuery('')
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-sm text-ink hover:bg-canvas ${
                        filters.userName === p.full_name ? 'bg-cyan-500/20 text-cyan-700' : ''
                      }`}
                    >
                      <span className="truncate">{p.full_name}</span>
                      {filters.userName === p.full_name && <Check size={14} />}
                    </button>
                  ))}
                  {filteredProfiles.length === 0 && (
                    <div className="px-2 py-3 text-center text-xs text-muted">لا يوجد نتائج</div>
                  )}
                </div>
              </div>
            )}
            {isUserDropdownOpen && (
              <div 
                className="fixed inset-0 z-40" 
                onClick={() => setIsUserDropdownOpen(false)} 
              />
            )}
          </div>
          <div>
            <select
              value={filters.tableName || ''}
              onChange={(e) => handleFilterChange('tableName', e.target.value)}
              className="w-full bg-canvas border border-line rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-primary appearance-none"
            >
              <option value="">جميع الجداول</option>
              <option value="profiles">profiles</option>
              <option value="roles">roles</option>
              <option value="role_permissions">role_permissions</option>
              <option value="user_permissions">user_permissions</option>
              <option value="leads">leads</option>
              <option value="companies">companies</option>
              <option value="teams">teams</option>
            </select>
          </div>
          <div>
            <select
              value={filters.action || ''}
              onChange={(e) => handleFilterChange('action', e.target.value)}
              className="w-full bg-canvas border border-line rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-primary appearance-none"
            >
              <option value="">جميع العمليات</option>
              <option value="INSERT">إضافة (INSERT)</option>
              <option value="UPDATE">تعديل (UPDATE)</option>
              <option value="DELETE">حذف (DELETE)</option>
            </select>
          </div>
          <div className="relative">
            <input 
              type="date"
              value={filters.date || ''}
              onChange={(e) => handleFilterChange('date', e.target.value)}
              className="w-full bg-canvas border border-line rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-primary [color-scheme:light]"
            />
          </div>
          <button 
            onClick={applyFilters}
            className="flex items-center justify-center gap-2 bg-primary-solid hover:bg-primary-solid-hover text-white font-bold rounded-lg py-2 transition"
          >
            <Filter size={16} />
            تطبيق الفلتر
          </button>
        </div>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
          <table className="w-full text-start text-sm text-zinc-700">
            <thead className="bg-canvas/50 text-xs font-semibold text-muted border-b border-line">
              <tr>
                <th className="px-6 py-4 text-start">الوقت والتاريخ</th>
                <th className="px-6 py-4 text-start">المستخدم</th>
                <th className="px-6 py-4 text-start">العملية</th>
                <th className="px-6 py-4 text-start">الجدول</th>
                <th className="px-6 py-4 text-start">السجل (Record)</th>
                <th className="px-6 py-4 text-start">IP Address</th>
                <th className="px-6 py-4 text-center">التفاصيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {initialLogs.map((log) => (
                <tr key={log.id} className="transition-colors hover:bg-zinc-50">
                  <td className="px-6 py-4 text-xs font-mono text-muted">
                    {new Date(log.created_at).toLocaleString('en-US', { hour12: false })}
                  </td>
                  <td className="px-6 py-4 font-semibold text-ink">
                    {log.user_name || <span className="text-zinc-500 font-normal">النظام</span>}
                  </td>
                  <td className="px-6 py-4">
                    {getActionBadge(log.action)}
                  </td>
                  <td className="px-6 py-4 font-mono text-xs text-indigo-700">
                    {log.table_name}
                  </td>
                  <td className="px-6 py-4 max-w-[200px]">
                    {getRecordName(log) ? (
                      <div className="flex flex-col">
                        <span className="font-semibold text-ink truncate" title={getRecordName(log)}>
                          {getRecordName(log)}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500 truncate" title={log.record_id}>
                          {log.record_id}
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono text-[10px] text-zinc-500 truncate block" title={log.record_id}>
                        {log.record_id}
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 font-mono text-[10px] text-zinc-500">
                    {log.ip_address || '—'}
                  </td>
                  <td className="px-6 py-4 text-center">
                    <button
                      onClick={() => setSelectedLog(log)}
                      className="inline-flex items-center justify-center p-2 rounded-lg bg-cyan-500/10 text-cyan-700 transition hover:bg-cyan-500/20"
                      title="عرض التفاصيل"
                    >
                      <Eye size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          
          {initialLogs.length === 0 && (
            <div className="p-12 text-center text-muted">
              لا توجد سجلات مطابقة لعملية البحث
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="border-t border-line p-4 flex items-center justify-between text-sm text-muted bg-canvas/30">
              <div>
                إجمالي السجلات: <span className="font-bold text-ink">{totalCount}</span>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  disabled={currentPage === 1}
                  onClick={() => handlePageChange(currentPage - 1)}
                  className="p-1 rounded-md hover:bg-zinc-50 disabled:opacity-50"
                >
                  <ChevronRight size={18} />
                </button>
                <span className="font-mono text-xs">
                  {currentPage} / {totalPages}
                </span>
                <button 
                  disabled={currentPage === totalPages}
                  onClick={() => handlePageChange(currentPage + 1)}
                  className="p-1 rounded-md hover:bg-zinc-50 disabled:opacity-50"
                >
                  <ChevronLeft size={18} />
                </button>
              </div>
            </div>
          )}
        </div>

      </div>

      {/* JSON Diff Modal */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-canvas/80 backdrop-blur-sm" onClick={() => setSelectedLog(null)} />
          <div className="relative w-full max-w-5xl rounded-2xl border border-line bg-surface shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-line p-6">
              <div>
                <h2 className="text-xl font-bold text-ink flex items-center gap-3">
                  تفاصيل السجل
                  {getActionBadge(selectedLog.action)}
                </h2>
                <div className="mt-2 text-xs text-muted font-mono flex items-center gap-4 flex-wrap">
                  <span>الجدول: <span className="text-cyan-700">{selectedLog.table_name}</span></span>
                  {getRecordName(selectedLog) && (
                    <span>الاسم: <span className="text-ink font-semibold font-sans">{getRecordName(selectedLog)}</span></span>
                  )}
                  <span>المعرف: {selectedLog.record_id}</span>
                  <span>التاريخ: {new Date(selectedLog.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                </div>
              </div>
              <button onClick={() => setSelectedLog(null)} className="rounded-xl p-2 text-muted hover:bg-zinc-50 hover:text-ink transition">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6 bg-canvas/30">
              <div className="max-w-3xl mx-auto w-full">
                {getDifferences(selectedLog.old_data, selectedLog.new_data, selectedLog.action).length > 0 ? (
                  <div className="flex flex-col gap-3">
                    {getDifferences(selectedLog.old_data, selectedLog.new_data, selectedLog.action).map((change, idx) => (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 bg-canvas/50 p-4 rounded-xl border border-line">
                        <div className="sm:w-1/3 text-sm font-bold text-zinc-700 flex items-center">
                          <span className="w-2 h-2 rounded-full bg-cyan-500/50 ml-2"></span>
                          {FIELD_LABELS[change.field] || change.field}
                        </div>
                        <div className="flex-1 flex items-center gap-2 sm:gap-4 mt-2 sm:mt-0">
                          {selectedLog.action !== 'CREATE' && selectedLog.action !== 'INSERT' && (
                            <>
                              <div className="flex-1 px-3 py-2 rounded-lg bg-red-500/10 text-red-700 text-sm border border-red-500/20 text-center font-semibold truncate" title={String(change.oldVal)}>
                                {formatValue(change.oldVal, profiles, mappings)}
                              </div>
                              <ArrowLeft size={16} className="text-zinc-500 shrink-0" />
                            </>
                          )}
                          {selectedLog.action !== 'DELETE' && (
                            <div className="flex-1 px-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 text-sm border border-emerald-500/20 text-center font-semibold truncate" title={String(change.newVal)}>
                              {formatValue(change.newVal, profiles, mappings)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center text-muted py-12">
                    لا توجد تغييرات في البيانات (أو التغييرات كانت في الحقول المخفية)
                  </div>
                )}
              </div>
            </div>
            
            <div className="border-t border-line p-6 bg-canvas/50 rounded-b-2xl">
              <button 
                onClick={() => setSelectedLog(null)}
                className="w-full rounded-xl bg-primary-solid py-3 text-sm font-bold text-white shadow-lg transition hover:bg-primary-solid-hover focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
