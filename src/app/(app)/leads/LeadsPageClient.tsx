'use client'

import { buildLeadSearchOrFilter, escapeLike } from '@/lib/search/leadSearch'
import { useState, useMemo, useTransition, useCallback, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'
import {
  Users,
  Plus,
  Search,
  Phone,
  Calendar,
  TrendingUp,
  Clock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Filter,
  Upload,
  Columns,
  ArrowRightLeft,
  X,
  Check,
  Loader2,
  UserCheck,
  AlertTriangle,
  Download,
  Trash2,
  Bell,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useSearchParams, usePathname } from 'next/navigation'
import type { SystemField, AppRole } from '@/types/database'
import type { LeadWithOwner } from './page'
import LeadFiltersPanel, { type FilterState } from '@/components/leads/LeadFiltersPanel'
import { massTransferLeads, massDeleteLeads, markLeadAsRead } from '@/app/actions/leads'
import { logPhoneCallInteraction } from '@/app/actions/engagement'
import { toggleHideRejectedLeads } from '@/app/actions/settings'
import { formatPhoneDisplay } from '@/lib/utils/phone'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  Constants & helpers
// ─────────────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50

/** Map lead_status values to badge colours */
const STATUS_STYLES: Record<string, string> = {
  'جديد': 'bg-blue-500/15 text-blue-700 ring-blue-500/25',
  'قيد التنفيذ': 'bg-primary/15 text-primary-ink ring-primary/25',
  'متابعة': 'bg-violet-500/15 text-violet-700 ring-violet-500/25',
  'مهتم': 'bg-teal-500/15 text-teal-700 ring-teal-500/25',
  'Closed Won': 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  'Closed Lost': 'bg-red-500/15 text-red-700 ring-red-500/25',
  'Not Interested': 'bg-zinc-500/15 text-muted ring-zinc-500/25',
  'Rejected': 'bg-red-500/15 text-red-700 ring-red-500/25',
  // Fallbacks
  'تم الإغلاق بنجاح': 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  'تم الإغلاق بخسارة': 'bg-red-500/15 text-red-700 ring-red-500/25',
  'غير مهتم': 'bg-zinc-500/15 text-muted ring-zinc-500/25',
  'مرفوض': 'bg-red-500/15 text-red-700 ring-red-500/25',
}
const STATUS_FALLBACK = 'bg-zinc-500/15 text-muted ring-zinc-500/25'

function statusStyle(s: string | null): string {
  if (!s) return STATUS_FALLBACK
  return STATUS_STYLES[s] ?? STATUS_FALLBACK
}

function getStatusLabel(s: string | null): string {
  if (!s || s === 'null' || s === 'undefined') return 'بدون حالة'
  const mapping: Record<string, string> = {
    'Closed Won': 'تم البيع',
    'Closed Lost': 'خسارة',
    'Not Interested': 'غير مهتم',
    'Rejected': 'مرفوض',
    'تم فتح حساب حقيقي': 'حساب حقيقي',
    'تم فتح حساب تجريبي': 'حساب تجريبي',
  }
  return mapping[s] || s
}

/** Safe date formatter */
function fmtDate(d: string | null): string {
  if (!d) return '—'
  try {
    return new Date(d).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return d
  }
}

/** Initials from full name */
function initials(name: string | null): string {
  if (!name) return '?'
  return name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? '')
    .join('')
}

// ─────────────────────────────────────────────────────────────────────────────
//  Toast component (inline, no dependency)
// ─────────────────────────────────────────────────────────────────────────────

function Toast({
  message,
  type,
  onClose,
}: {
  message: string
  type: 'success' | 'error'
  onClose: () => void
}) {
  return (
    <div
      role="alert"
      className={`fixed bottom-4 left-4 z-[9999] flex items-center gap-3 rounded-xl px-5 py-3.5 shadow-xl animate-in slide-in-from-bottom-5 ${type === 'success'
        ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20'
        : 'bg-red-500/10 text-red-700 ring-1 ring-red-500/20'
        }`}
    >
      {type === 'success' ? (
        <CheckCircle2 size={20} className="text-emerald-600" />
      ) : (
        <AlertTriangle size={20} className="text-red-600" />
      )}
      <span className="font-semibold">{message}</span>
      <button
        onClick={onClose}
        className="ms-2 rounded-lg p-1 transition-colors hover:bg-zinc-100"
      >
        <X size={16} />
      </button>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mass Transfer Modal
// ─────────────────────────────────────────────────────────────────────────────

function MassTransferModal({
  isOpen,
  onClose,
  onTransfer,
  selectedCount,
  profiles,
  isPending,
}: {
  isOpen: boolean
  onClose: () => void
  onTransfer: (newOwnerId: string) => void
  selectedCount: number
  profiles: { id: string; full_name: string; role?: string }[]
  isPending: boolean
}) {
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>('')

  const filteredProfiles = useMemo(() => {
    const q = employeeSearch.toLowerCase()
    return q
      ? profiles.filter((p) => p.full_name.toLowerCase().includes(q))
      : profiles
  }, [profiles, employeeSearch])

  function handleSubmit() {
    if (!selectedOwnerId) return
    onTransfer(selectedOwnerId)
  }

  function handleClose() {
    if (isPending) return
    setSelectedOwnerId('')
    setEmployeeSearch('')
    onClose()
  }

  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="absolute inset-0 bg-zinc-900/40 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        dir="rtl"
        className="relative z-10 w-full max-w-md rounded-2xl border border-line bg-surface shadow-2xl shadow-zinc-900/10 animate-in zoom-in-95 slide-in-from-bottom-4 duration-200"
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
              <ArrowRightLeft size={16} className="text-primary-ink" />
            </div>
            <div>
              <h2 id="transfer-modal-title" className="text-base font-bold text-ink">
                نقل الملكية
              </h2>
              <p className="text-xs text-muted">
                تعيين موظف جديد لـ {selectedCount} عميل
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isPending}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl bg-primary-soft px-4 py-3 ring-1 ring-primary/20">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-primary-ink" />
            <p className="text-[12px] leading-5 text-zinc-700">
              سيتم نقل ملكية{' '}
              <span className="font-bold text-primary-ink">
                {selectedCount} عميل
              </span>{' '}
              إلى الموظف المحدد. بعد النقل، ستختفي هذه السجلات من قائمتك فوراً.
            </p>
          </div>

          <div>
            <label
              htmlFor="employee-search"
              className="mb-1.5 block text-xs font-semibold text-muted"
            >
              البحث عن موظف
            </label>
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                id="employee-search"
                type="text"
                disabled={isPending}
                placeholder="اكتب اسم الموظف..."
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                className="w-full rounded-xl border border-line bg-zinc-100 py-2.5 pe-3 ps-9 text-sm text-ink placeholder-zinc-400 transition focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
              />
            </div>
          </div>

          <div className="h-48 overflow-y-auto rounded-xl border border-line bg-zinc-100 p-2">
            {filteredProfiles.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
                <UserCheck size={20} />
                <span className="text-xs">لا يوجد موظف بهذا الاسم</span>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredProfiles.map((profile) => {
                  const isSelected = selectedOwnerId === profile.id
                  return (
                    <button
                      key={profile.id}
                      onClick={() => setSelectedOwnerId(profile.id)}
                      disabled={isPending}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-start transition ${isSelected
                        ? 'bg-primary-soft ring-1 ring-primary/30'
                        : 'hover:bg-zinc-50'
                        }`}
                    >
                      <div className="flex flex-col">
                        <span className={`text-sm ${isSelected ? 'text-primary-ink' : 'text-zinc-700'}`}>
                          {profile.full_name}
                        </span>
                        {profile.role && (
                          <span className={`text-[10px] ${isSelected ? 'text-primary-ink/70' : 'text-zinc-500'}`}>
                            {getRoleLabel(profile.role)}
                          </span>
                        )}
                      </div>
                      {isSelected && <Check size={14} className="text-primary-ink" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-line bg-zinc-100 px-6 py-4">
          <button
            onClick={handleClose}
            disabled={isPending}
            className="rounded-xl px-5 py-2.5 text-sm font-semibold text-muted transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none"
          >
            إلغاء
          </button>
          <button
            onClick={handleSubmit}
            disabled={!selectedOwnerId || isPending}
            className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:pointer-events-none disabled:opacity-50"
          >
            {isPending ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                جاري النقل...
              </>
            ) : (
              'تأكيد النقل'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'الإدارة العليا',
  SALES_SUPERVISOR: 'مشرف مبيعات',
  DATA_MANAGER: 'مدير بيانات',
  SALES_REP: 'مندوب مبيعات',
}

function getRoleLabel(role?: string) {
  if (!role) return ''
  return ROLE_LABELS[role] || role
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main Component
// ─────────────────────────────────────────────────────────────────────────────


/** Columns the list may be sorted by (the sort field comes from the URL). */
const SORTABLE_COLUMNS = new Set(['created_at', 'updated_at', 'lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id'])

export interface LeadsPageClientProps {
  initialLeads: LeadWithOwner[]
  totalLeads?: number
  systemFields: SystemField[]
  userRole: AppRole
  currentUser?: { id: string; full_name: string; role: string; data_scope_level?: string }
  profiles: { id: string; full_name: string; role?: string; team_id?: string | null; teams?: any }[]
  transferProfiles?: { id: string; full_name: string; role?: string; team_id?: string | null; teams?: any }[]
  teams?: { id: string; name: string }[]
  serverStatusCounts: Record<string, number>
  serverUnreadCount: number
  canDelete?: boolean
  canExport?: boolean
  canImport?: boolean
  canTransfer?: boolean
  canCreate?: boolean
  canEdit?: boolean
  roleName?: string
  isHideRejectedEnabled?: boolean
}

export default function LeadsPageClient({
  initialLeads,
  totalLeads = 0,
  systemFields,
  userRole,
  currentUser,
  profiles,
  transferProfiles,
  teams = [],
  serverStatusCounts,
  serverUnreadCount,
  canDelete = false,
  canExport = false,
  canImport = false,
  canTransfer = false,
  canCreate = false,
  canEdit = false,
  roleName = '',
  isHideRejectedEnabled = false,
}: LeadsPageClientProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()

  const currentSearch = searchParams.get('search') || ''
  const currentPage = parseInt(searchParams.get('page') || '1', 10)
  const currentSortField = searchParams.get('sortField') || 'created_at'
  const currentSortDir = searchParams.get('sortDir') || 'desc'

  const initialFilters: FilterState = {}
  searchParams.forEach((value, key) => {
    if (key.startsWith('adv_')) {
      const fieldName = key.replace('adv_', '')
      initialFilters[fieldName] = value
    }
  })
  
  if (currentUser?.data_scope_level === 'OWN' && !initialFilters['owner_id']) {
    initialFilters['owner_id'] = currentUser.id;
  }

  // ── Lift initial leads into mutable state so Realtime can patch it ──────────
  const [leads, setLeads] = useState<LeadWithOwner[]>(initialLeads)
  // Sync when SSR sends a fresh set (e.g. after page navigation)
  const prevInitialLeadsRef = useRef(initialLeads)
  useEffect(() => {
    if (prevInitialLeadsRef.current !== initialLeads) {
      prevInitialLeadsRef.current = initialLeads
      setLeads(initialLeads)
    }
  }, [initialLeads])

  // Banner shown when an INSERT arrives on a different page
  const [newLeadsAvailable, setNewLeadsAvailable] = useState(false)
  const [isBannerRefreshing, setIsBannerRefreshing] = useState(false)

  const [searchInput, setSearchInput] = useState(currentSearch)
  const [advancedFilters, setAdvancedFilters] = useState<FilterState>(initialFilters)
  // Sync state if initialFilters changes from outside navigation (e.g. browser back button)
  const prevInitialFiltersRef = useRef(initialFilters)
  useEffect(() => {
    if (isFilterPushingRef.current) return
    if (JSON.stringify(prevInitialFiltersRef.current) !== JSON.stringify(initialFilters)) {
      prevInitialFiltersRef.current = initialFilters
      setAdvancedFilters(initialFilters)
    }
  }, [initialFilters])
  const [optimisticRead, setOptimisticRead] = useState<Set<string>>(new Set())
  const isUnreadFilterActive = searchParams.get('unread') === 'true'

  const [visibleColumns, setVisibleColumns] = useState<string[]>([
    'lead_name', 'unified_phone', 'lead_status', 'lead_source', 'owner_id', 'last_contact_date', 'updated_at'
  ])

  const [isColumnsLoaded, setIsColumnsLoaded] = useState(false)

  // Load from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem('crm-visible-columns')
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setVisibleColumns(parsed)
        }
      } catch (e) { }
    }
    setIsColumnsLoaded(true)
  }, [])

  // Save to localStorage on change
  useEffect(() => {
    if (isColumnsLoaded) {
      localStorage.setItem('crm-visible-columns', JSON.stringify(visibleColumns))
    }
  }, [visibleColumns, isColumnsLoaded])

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  // Export state
  const [isExporting, setIsExporting] = useState(false)

  // CEO Toggle state
  const isCeoOrViceCeo = roleName === 'الرئيس التنفيذي' || roleName === 'نائبة الرئيس التنفيذي'
  const [isHideRejected, setIsHideRejected] = useState(isHideRejectedEnabled)
  const [isTogglingHide, setIsTogglingHide] = useState(false)

  // ── Supabase client (stable reference) ───────────────────────────────────
  const supabase = createClient()

  // ── Client-side fetch for the "new leads" banner ──────────────────────────
  // Fetches the first page using the current active search params, updates
  // local state, and dismisses the banner — zero router.refresh() calls.
  const fetchPage1ClientSide = useCallback(async () => {
    setIsBannerRefreshing(true)
    try {
      let query = (supabase as any)
        .from('leads')
        .select(`
          id, lead_name, unified_phone, lead_status, lead_source,
          last_contact_date, custom_data, owner_id, created_at, updated_at, is_read,
          owner:profiles!owner_id ( full_name )
        `)
        .is('deleted_at', null)

      const searchFilter = buildLeadSearchOrFilter(searchParams.get('search'))
      if (searchFilter) {
        query = query.or(searchFilter)
      }

      // Apply advanced filters from URL
      searchParams.forEach((val, key) => {
        if (!key.startsWith('adv_') || !val) return
        const field = key.replace('adv_', '')
        if (!/^[A-Za-z0-9_]{1,64}$/.test(field)) return
        if (field === 'lead_source') query = query.eq('lead_source', val)
        else if (field === 'owner_id') query = query.eq('owner_id', val)
        else if (field === 'account_type') {
          if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
            query = query.or('custom_data->>account_type.ilike.حساب حقيقي%,lead_status.ilike.%حساب حقيقي%')
          } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
            query = query.or('custom_data->>account_type.ilike.حساب تجريبي%,lead_status.ilike.%حساب تجريبي%')
          } else {
            query = query.ilike(`custom_data->>${field}`, `${escapeLike(val)}%`)
          }
        }
        else if (field === 'lead_status') {
          if (val === 'null' || !val) {
            query = query.is('lead_status', null)
          } else if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
            query = query.or('lead_status.ilike.%حساب حقيقي%,custom_data->>account_type.ilike.حساب حقيقي%')
          } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
            query = query.or('lead_status.ilike.%حساب تجريبي%,custom_data->>account_type.ilike.حساب تجريبي%')
          } else {
            query = query.eq('lead_status', val)
          }
        }
        else if (field === 'created_at') query = query.gte('created_at', `${val}T00:00:00Z`).lte('created_at', `${val}T23:59:59Z`)
        else if (field === 'updated_at') query = query.gte('updated_at', `${val}T00:00:00Z`).lte('updated_at', `${val}T23:59:59Z`)
        else if (field === 'last_contact_date') query = query.gte('last_contact_date', `${val}T00:00:00Z`).lte('last_contact_date', `${val}T23:59:59Z`)
        else query = query.ilike(`custom_data->>${field}`, `${escapeLike(val)}%`)
      })

      const sortField = searchParams.get('sortField') || 'created_at'
      const sortDir = searchParams.get('sortDir') || 'desc'
      query = query.order(SORTABLE_COLUMNS.has(sortField) ? sortField : 'created_at', { ascending: sortDir === 'asc' })

      query = query.range(0, 49) // PAGE_SIZE - 1

      const { data } = await query
      if (data) {
        setLeads(data as LeadWithOwner[])
        // Reset to page 1 in URL without a server round-trip
        const params = new URLSearchParams(searchParams.toString())
        params.delete('page')
        router.replace(pathname + '?' + params.toString(), { scroll: false })
      }
    } catch (err) {
      console.error('[LeadsRealtime] fetchPage1 failed:', err)
    } finally {
      setIsBannerRefreshing(false)
      setNewLeadsAvailable(false)
    }
  }, [searchParams, pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Realtime on the leads table (kept light) ─────────────────────────────
  // Every postgres_changes event costs Supabase an RLS check per subscriber,
  // so a 9,000-row import used to mean 9,000 checks x every open browser.
  //  1. Updates: only for the leads on this page (id=in.(...), max 100 ids).
  //     A soft delete arrives as an update with deleted_at set -> removed.
  //  2. Inserts: only to show the "new leads" banner, so the channel closes
  //     after the first insert and reopens when the banner is cleared.
  const isSalesRep = currentUser?.data_scope_level === 'OWN'
  const visibleIdsKey = useMemo(() => leads.map((l) => l.id).slice(0, 100).sort().join(','), [leads])

  useEffect(() => {
    if (!visibleIdsKey) return
    const channel = (supabase as any)
      .channel(`leads-visible-${visibleIdsKey.length}-${visibleIdsKey.slice(0, 36)}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'leads', filter: `id=in.(${visibleIdsKey})` },
        (payload: { new: LeadWithOwner & { deleted_at?: string | null } }) => {
          const row = payload.new
          if (row.deleted_at) {
            setLeads((prev) => prev.filter((l) => l.id !== row.id))
          } else {
            setLeads((prev) => prev.map((l) => (l.id === row.id ? { ...l, ...row } : l)))
          }
        },
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [visibleIdsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (newLeadsAvailable) return // banner already shown: no need to listen
    const insertConfig: Record<string, any> = { event: 'INSERT', schema: 'public', table: 'leads' }
    // Sales reps only care about leads assigned to them
    if (isSalesRep && currentUser?.id) insertConfig.filter = `owner_id=eq.${currentUser.id}`

    const channel = (supabase as any)
      .channel(`leads-new-${currentUser?.id ?? 'anon'}`)
      .on('postgres_changes', insertConfig, () => {
        // Can't safely inject into a paginated list — show the banner instead.
        setNewLeadsAvailable(true)
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [newLeadsAvailable, isSalesRep, currentUser?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Toast state
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  function showToast(message: string, type: 'success' | 'error') {
    setToast({ message, type })
    setTimeout(() => setToast(null), 5000)
  }

  const canMassTransfer = canTransfer

  const updateQueryString = useCallback(
    (name: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value) {
        params.set(name, value)
      } else {
        params.delete(name)
      }
      if (name !== 'page') {
        params.delete('page')
      }
      router.push(pathname + '?' + params.toString())
    },
    [searchParams, pathname, router]
  )

  const updateMultipleQueryStrings = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString())
      let changed = false
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null) {
          if (params.has(key)) {
            params.delete(key)
            changed = true
          }
        } else {
          if (params.get(key) !== value) {
            params.set(key, value)
            changed = true
          }
        }
      })
      if (changed) {
        params.delete('page')
        router.push(pathname + '?' + params.toString())
      }
    },
    [searchParams, pathname, router]
  )

  const isStatusActive = useCallback((val: string) => {
    if (val === 'ALL') {
      return !advancedFilters['lead_status'] && !advancedFilters['account_type'] && !isUnreadFilterActive
    }
    if (val === 'UNREAD') {
      return isUnreadFilterActive
    }
    if (val === 'حساب حقيقي') {
      return (
        (advancedFilters['account_type'] === 'حساب حقيقي' ||
         advancedFilters['lead_status'] === 'حساب حقيقي' ||
         advancedFilters['lead_status'] === 'تم فتح حساب حقيقي') &&
        !isUnreadFilterActive
      )
    }
    if (val === 'حساب تجريبي') {
      return (
        (advancedFilters['account_type'] === 'حساب تجريبي' ||
         advancedFilters['lead_status'] === 'حساب تجريبي' ||
         advancedFilters['lead_status'] === 'تم فتح حساب تجريبي') &&
        !isUnreadFilterActive
      )
    }
    return advancedFilters['lead_status'] === val && !isUnreadFilterActive
  }, [advancedFilters, isUnreadFilterActive])

  // Debounce search
  useEffect(() => {
    const handler = setTimeout(() => {
      if (searchInput !== currentSearch) {
        updateQueryString('search', searchInput)
      }
    }, 500)
    return () => clearTimeout(handler)
  }, [searchInput, currentSearch, updateQueryString])

  const handleStatus = (val: string) => {
    const newFilters = { ...advancedFilters }
    if (val === 'ALL') {
      delete newFilters['lead_status']
      delete newFilters['account_type']
    } else if (val === 'UNREAD') {
      delete newFilters['lead_status']
      delete newFilters['account_type']
    } else if (val === 'حساب تجريبي' || val === 'حساب حقيقي') {
      newFilters['account_type'] = val
      delete newFilters['lead_status']
    } else {
      newFilters['lead_status'] = val
      delete newFilters['account_type']
    }
    
    // Clean up old status param if it exists to prevent conflicts
    if (searchParams.has('status')) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('status')
      params.delete('page')
      router.push(pathname + '?' + params.toString())
    }

    if (val === 'UNREAD') {
      updateQueryString('unread', 'true')
    } else {
      updateQueryString('unread', '')
    }

    setAdvancedFilters(newFilters)
    setPage(1)
  }
  const setPage = (p: number) => updateQueryString('page', p.toString())
  
  const setSortField = (field: string) => updateQueryString('sortField', field)
  const setSortDirection = (dir: string) => updateQueryString('sortDir', dir)
  
  const PAGE_SIZE = 50
  
  const statusField = systemFields.find(f => f.field_name === 'lead_status')
  const statusOptions = (Array.isArray(statusField?.options) ? statusField.options : ['جديد', 'قيد التواصل', 'Closed Won']) as string[]

  const statusCounts = serverStatusCounts;

  const topStatuses = Object.entries(statusCounts)
    .filter(([status]) => {
      if (!status) return false
      const s = status.trim()
      return s && s !== 'null' && s !== 'undefined'
    })
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([status, count]) => ({ status: status.trim(), count }));

  while (topStatuses.length < 3) {
    const fallback = statusOptions.find(s => typeof s === 'string' && s !== 'null' && s !== 'undefined' && !topStatuses.some(ts => ts.status === s));
    if (fallback) topStatuses.push({ status: fallback, count: 0 });
    else {
      const generic = ['عميل جديد', 'متابعة لاحقة', 'مهتم'].find(s => !topStatuses.some(ts => ts.status === s));
      if (generic) topStatuses.push({ status: generic, count: 0 });
      else break;
    }
  }

  const uniqueStatuses = Array.from(
    new Set(
      Object.keys(serverStatusCounts)
        .map(s => s?.trim())
        .filter((s): s is string => Boolean(s) && s !== 'null' && s !== 'undefined')
    )
  )

  const quickFilters = ['حساب حقيقي', 'حساب تجريبي', 'مرفوض', 'متابعة لاحقة']

  const unreadCount = Math.max(0, serverUnreadCount - optimisticRead.size)

  const standardColumns: { id: string; label: string; isCustom?: boolean; fieldName?: string }[] = [
    { id: 'lead_name', label: 'العميل' },
    { id: 'unified_phone', label: 'الهاتف' },
    { id: 'lead_status', label: 'الحالة' },
    { id: 'lead_source', label: 'المصدر' },
    { id: 'owner_id', label: 'المسؤول' },
    { id: 'last_contact_date', label: 'آخر تواصل' },
    { id: 'updated_at', label: 'آخر التعديلات' },
    { id: 'created_at', label: 'تاريخ الإضافة' }
  ]

  const allAvailableColumns = [
    ...standardColumns,
    ...systemFields.filter(f => !['lead_status', 'lead_source', 'owner_id'].includes(f.field_name)).map(f => ({
      id: `custom_${f.field_name}`,
      label: f.field_label,
      isCustom: true,
      fieldName: f.field_name
    }))
  ]

  // Advanced filters push to URL
  // Guard ref: prevents the effect from re-firing when the URL change
  // was caused by this same effect (breaks the double-SSR-round-trip cycle).
  const isFilterPushingRef = useRef(false)
  useEffect(() => {
    // If we ourselves just triggered a URL push, skip this invocation.
    if (isFilterPushingRef.current) {
      isFilterPushingRef.current = false
      return
    }

    // Collect all current adv_ params
    const updates: Record<string, string | null> = {}
    searchParams.forEach((val, key) => {
      if (key.startsWith('adv_')) {
        updates[key] = null // mark for deletion unless in state
      }
    })
    
    // Add new ones
    Object.entries(advancedFilters).forEach(([key, val]) => {
      if (val) {
        updates[`adv_${key}`] = String(val)
      } else {
        updates[`adv_${key}`] = null
      }
    })

    // Compare to avoid infinite loops
    let hasChanges = false
    Object.entries(updates).forEach(([k, v]) => {
      if (v === null && searchParams.has(k)) hasChanges = true
      if (v !== null && searchParams.get(k) !== v) hasChanges = true
    })

    if (hasChanges) {
      isFilterPushingRef.current = true
      updateMultipleQueryStrings(updates)
    }
  }, [advancedFilters]) // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    let result = leads

    if (isUnreadFilterActive) {
      result = result.filter(l => !optimisticRead.has(l.id))
    }

    result = [...result]

    result.sort((a, b) => {
      let valA: any = null;
      let valB: any = null;

      if (currentSortField.startsWith('custom_')) {
        const fieldName = currentSortField.replace('custom_', '');
        valA = a.custom_data?.[fieldName];
        valB = b.custom_data?.[fieldName];
      } else if (currentSortField === 'lead_name') {
        valA = a.lead_name;
        valB = b.lead_name;
      } else if (currentSortField === 'unified_phone') {
        valA = a.unified_phone;
        valB = b.unified_phone;
      } else if (currentSortField === 'lead_status') {
        valA = a.lead_status;
        valB = b.lead_status;
      } else if (currentSortField === 'lead_source') {
        valA = a.lead_source;
        valB = b.lead_source;
      } else if (currentSortField === 'owner_id') {
        valA = a.owner?.full_name;
        valB = b.owner?.full_name;
      } else if (currentSortField === 'last_contact_date') {
        valA = a.last_contact_date ? new Date(a.last_contact_date).getTime() : 0;
        valB = b.last_contact_date ? new Date(b.last_contact_date).getTime() : 0;
      } else if (currentSortField === 'updated_at') {
        valA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        valB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      } else if (currentSortField === 'created_at') {
        valA = a.created_at ? new Date(a.created_at).getTime() : 0;
        valB = b.created_at ? new Date(b.created_at).getTime() : 0;
      }

      if (valA === valB) return 0;
      const comp = valA > valB ? 1 : -1;
      return currentSortDir === 'asc' ? comp : -comp;
    })

    return result
  }, [leads, advancedFilters, currentSortField, currentSortDir, isUnreadFilterActive, optimisticRead])

  const paginated = filtered
  const totalPages = Math.max(1, Math.ceil(totalLeads / PAGE_SIZE))



  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      paginated.forEach((l) => next.add(l.id))
      return next
    })
  }, [paginated])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  const allPageSelected =
    paginated.length > 0 && paginated.every((l) => selectedIds.has(l.id))
  const somePageSelected =
    paginated.some((l) => selectedIds.has(l.id)) && !allPageSelected

  function handleHeaderCheckbox() {
    if (allPageSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        paginated.forEach((l) => next.delete(l.id))
        return next
      })
    } else {
      selectAllVisible()
    }
  }

  function handleTransferConfirm(newOwnerId: string) {
    const ids = Array.from(selectedIds)
    startTransition(async () => {
      const result = await massTransferLeads(ids, newOwnerId)
      setIsTransferModalOpen(false)
      clearSelection()

      if (result.success) {
        showToast(
          `✓ تم نقل ملكية ${result.data.transferred} عميل بنجاح`,
          'success',
        )
        // Optimistic: remove transferred leads from the local list
        // (Sales Reps lose ownership → leads leave their view; admins see the owner change via Realtime UPDATE)
        if (currentUser?.data_scope_level === 'OWN') {
          setLeads((prev) => prev.filter((l) => !ids.includes(l.id)))
        }
      } else {
        showToast(result.error || 'Unknown error', 'error')
      }
    })
  }

  function handleBulkDelete() {
    if (!confirm('هل أنت متأكد من حذف العملاء المحددين؟ سيتم نقلهم لسلة المهملات.')) return;

    const ids = Array.from(selectedIds)
    // Optimistic: remove immediately from local state
    setLeads((prev) => prev.filter((l) => !ids.includes(l.id)))
    clearSelection()

    startTransition(async () => {
      const result = await massDeleteLeads(ids)
      if (result.success) {
        showToast(`تم حذف ${result.data?.deleted} عميل بنجاح`, 'success')
        // Realtime DELETE events will confirm the removal; no router.refresh() needed
      } else {
        // Revert: re-add the leads back
        showToast(result.error || 'حدث خطأ', 'error')
        setLeads((prev) => {
          const existing = new Set(prev.map((l) => l.id))
          const reverted = initialLeads.filter((l) => ids.includes(l.id) && !existing.has(l.id))
          return [...prev, ...reverted]
        })
      }
    })
  }

  async function handleExportExcel() {
    setIsExporting(true)
    try {
      // Only the list filters are sent; the server reads every matching lead.
      const paramsObj = Object.fromEntries(searchParams.entries())
      const res = await fetch('/api/export/excel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ params: paramsObj })
      })

      if (!res.ok) {
        throw new Error(await res.text())
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `Leads_Export_${new Date().toISOString().split('T')[0]}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)

      showToast('✓ تم تصدير العملاء بنجاح', 'success')
    } catch (e) {
      console.error(e)
      showToast('حدث خطأ أثناء التصدير', 'error')
    } finally {
      setIsExporting(false)
    }
  }

  const [isFiltersOpen, setIsFiltersOpen] = useState(false)
  const [isColumnPickerOpen, setIsColumnPickerOpen] = useState(false)

  return (
    <div className="min-h-screen bg-canvas">
      <div className="h-1 w-full bg-gradient-to-r from-transparent via-primary/50 to-transparent" />

      {selectedIds.size > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 z-40 w-[95%] max-w-lg sm:w-auto -translate-x-1/2 animate-in slide-in-from-bottom-10 fade-in duration-300">
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-4 rounded-2xl border border-primary-border bg-surface/95 px-5 py-3 shadow-2xl shadow-primary/10 backdrop-blur-md">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <CheckCircle2 size={18} className="text-primary-ink" />
              <span>تم تحديد</span>
              <span className="flex h-6 min-w-[24px] items-center justify-center rounded-md bg-primary/15 px-1 text-primary-ink">
                {selectedIds.size}
              </span>
              <span>عملاء</span>
            </div>

            <div className="h-6 w-px bg-zinc-100" />

            <div className="flex items-center gap-2">
              {canMassTransfer && (
                <button
                  onClick={() => setIsTransferModalOpen(true)}
                  className="flex items-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover"
                >
                  <ArrowRightLeft size={16} />
                  نقل الملكية
                </button>
              )}
              {canDelete && (
                <button
                  onClick={handleBulkDelete}
                  disabled={isPending}
                  className="flex items-center gap-2 rounded-xl bg-red-500/10 px-4 py-2 text-sm font-bold text-red-600 transition hover:bg-red-500/20 disabled:pointer-events-none disabled:opacity-50"
                >
                  <Trash2 size={16} />
                  {isPending ? 'جاري الحذف...' : 'حذف'}
                </button>
              )}
              <button
                onClick={clearSelection}
                className="rounded-xl px-4 py-2 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-100 hover:text-ink"
              >
                إلغاء التحديد
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      <MassTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        onTransfer={handleTransferConfirm}
        selectedCount={selectedIds.size}
        profiles={(transferProfiles || profiles).filter(p => p.id !== currentUser?.id)}
        isPending={isPending}
      />

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold text-ink sm:text-3xl">
              العملاء المحتملون
            </h1>
            <p className="mt-1 text-sm text-muted">
              إدارة وتحليل بيانات عملائك المحتملين
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isCeoOrViceCeo && (
              <div className="flex items-center gap-2 rounded-xl bg-surface px-4 py-2 ring-1 ring-line">
                <label className="text-sm font-medium text-zinc-700">
                  إخفاء المرفوضين عن الموظفين
                </label>
                <button
                  disabled={isTogglingHide}
                  onClick={async () => {
                    setIsTogglingHide(true)
                    const nextValue = !isHideRejected
                    setIsHideRejected(nextValue)
                    const res = await toggleHideRejectedLeads(nextValue)
                    if (res?.error) {
                      showToast(res.error, 'error')
                      setIsHideRejected(!nextValue)
                    } else {
                      showToast(nextValue ? 'تم إخفاء العملاء المرفوضين' : 'تم إظهار العملاء المرفوضين', 'success')
                    }
                    setIsTogglingHide(false)
                  }}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    isHideRejected ? 'bg-emerald-500' : 'bg-zinc-400'
                  } ${isTogglingHide ? 'opacity-50 pointer-events-none' : ''}`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      isHideRejected ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}
            {canImport && (
              <Link
                prefetch={false}
                href="/leads/import"
                className="flex items-center gap-2 rounded-xl bg-primary-soft px-4 py-2.5 text-sm font-medium text-primary-ink ring-1 ring-primary/20 transition hover:bg-primary-soft"
              >
                <Upload size={18} />
                استيراد (Excel)
              </Link>
            )}
            {canExport && (
              <button
                onClick={handleExportExcel}
                disabled={isExporting}
                className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-700 ring-1 ring-emerald-500/20 transition hover:bg-emerald-500/20 disabled:opacity-50"
              >
                {isExporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                تصدير الإكسيل
              </button>
            )}
            {canCreate && (
              <Link
                prefetch={false}
                href="/leads/new"
                className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover"
              >
                <Plus size={18} />
                إضافة عميل جديد
              </Link>
            )}
          </div>
        </div>

        <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-50">
                <Users className="text-zinc-700" size={20} />
              </div>
              <div>
                <p className="text-xs font-medium text-muted">إجمالي العملاء</p>
                <p className="text-xl font-bold text-ink">{totalLeads}</p>
              </div>
            </div>
          </div>
          <button 
            onClick={() => { 
              if (isUnreadFilterActive) {
                updateMultipleQueryStrings({ unread: null, transfer_date: null });
              } else {
                updateQueryString('unread', 'true');
              }
            }}
            className={`rounded-2xl border p-5 text-start transition ${isUnreadFilterActive ? 'border-red-500 bg-red-500/10' : 'border-line bg-surface hover:bg-zinc-50'}`}
          >
            <div className="flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${isUnreadFilterActive ? 'bg-red-500/20' : 'bg-red-500/10'}`}>
                <Bell className="text-red-700" size={20} />
              </div>
              <div>
                <p className={`text-xs font-medium ${isUnreadFilterActive ? 'text-red-700' : 'text-muted'}`}>غير مقروء</p>
                <p className={`text-xl font-bold ${isUnreadFilterActive ? 'text-red-700' : 'text-ink'}`}>{unreadCount}</p>
              </div>
            </div>
          </button>
          {topStatuses.map((ts, idx) => {
            const colors = ['blue', 'primary', 'emerald'];
            const color = colors[idx] || 'blue';
            const bgClass = color === 'blue' ? 'bg-blue-500/5 border-blue-500/20'
              : color === 'primary' ? 'bg-primary-soft/60 border-primary-border'
                : 'bg-emerald-500/5 border-emerald-500/20';
            const iconBg = color === 'blue' ? 'bg-blue-500/10'
              : color === 'primary' ? 'bg-primary-soft'
                : 'bg-emerald-500/10';
            const iconColor = color === 'blue' ? 'text-blue-700'
              : color === 'primary' ? 'text-primary-ink'
                : 'text-emerald-700';
            const labelColor = color === 'blue' ? 'text-blue-700/70'
              : color === 'primary' ? 'text-primary-ink/70'
                : 'text-emerald-700/70';
            const valColor = color === 'blue' ? 'text-blue-700'
              : color === 'primary' ? 'text-primary-ink'
                : 'text-emerald-700';

            const Icon = idx === 0 ? Plus : idx === 1 ? TrendingUp : CheckCircle2;

            return (
              <div key={ts.status} className={`rounded-2xl border p-5 ${bgClass}`}>
                <div className="flex items-center gap-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconBg}`}>
                    <Icon className={iconColor} size={20} />
                  </div>
                  <div>
                    <p className={`text-xs font-medium ${labelColor}`}>{ts.status}</p>
                    <p className={`text-xl font-bold ${valColor}`}>{ts.count}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* ── New Leads Banner ──────────────────────────────────────────── */}
        {newLeadsAvailable && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-primary-border bg-primary-soft px-4 py-3 animate-in slide-in-from-top-2 duration-300">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-primary-ink">
                🔔
              </span>
              <p className="text-sm font-semibold text-primary-ink">
                تم إضافة عملاء جدد — انقر لتحديث القائمة
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                id="new-leads-refresh-btn"
                onClick={fetchPage1ClientSide}
                disabled={isBannerRefreshing}
                className="flex items-center gap-1.5 rounded-lg bg-primary-solid px-3 py-1.5 text-xs font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-50"
              >
                {isBannerRefreshing ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <>
                    <span>تحديث</span>
                  </>
                )}
              </button>
              <button
                onClick={() => setNewLeadsAvailable(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-primary-ink/60 transition hover:text-primary-ink"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="mb-6 space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:w-[320px]">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
              <input
                type="text"
                // auto: Arabic names read RTL, a pasted "+963 …" stays LTR so the "+" keeps its place
                dir="auto"
                placeholder="ابحث بالاسم أو الهاتف..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="w-full rounded-xl border border-line bg-zinc-100 py-2.5 pl-4 pr-10 text-sm text-ink placeholder-zinc-400 transition focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div className="relative">
              <button
                onClick={() => setIsColumnPickerOpen(!isColumnPickerOpen)}
                className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${isColumnPickerOpen
                  ? 'border-primary/50 bg-primary-soft text-primary-ink'
                  : 'border-line bg-surface text-zinc-700 hover:bg-zinc-50 hover:text-ink'
                  }`}
              >
                <Columns size={18} />
                الأعمدة
              </button>

              {isColumnPickerOpen && (
                <div className="absolute left-0 top-full z-50 mt-2 w-64 rounded-2xl border border-line bg-surface p-4 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-ink">إظهار الأعمدة</h3>
                  </div>
                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {allAvailableColumns.map(col => (
                      <label key={col.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-zinc-50">
                        <input
                          type="checkbox"
                          checked={visibleColumns.includes(col.id)}
                          onChange={(e) => {
                            if (e.target.checked) setVisibleColumns([...visibleColumns, col.id]);
                            else setVisibleColumns(visibleColumns.filter(c => c !== col.id));
                          }}
                          className="h-4 w-4 rounded border-zinc-300 bg-zinc-100 text-primary-ink focus:ring-primary focus:ring-offset-white"
                        />
                        <span className="text-sm text-zinc-700">{col.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => setIsFiltersOpen(!isFiltersOpen)}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${isFiltersOpen || Object.keys(advancedFilters).length > 0
                ? 'border-primary/50 bg-primary-soft text-primary-ink'
                : 'border-line bg-surface text-zinc-700 hover:bg-zinc-50 hover:text-ink'
                }`}
            >
              <Filter size={18} />
              الفلاتر المتقدمة
              {Object.keys(advancedFilters).length > 0 && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary-solid text-[10px] font-bold text-white">
                  {Object.keys(advancedFilters).length}
                </span>
              )}
            </button>
          </div>

          {isFiltersOpen && (
            <LeadFiltersPanel
              isOpen={isFiltersOpen}
              onClose={() => setIsFiltersOpen(false)}
              systemFields={systemFields}
              profiles={profiles}
              teams={teams}
              filters={advancedFilters}
              currentUser={currentUser}
              onFilterChange={(state: FilterState) => {
                setAdvancedFilters(state)
                setPage(1)
              }}
              onClearAll={() => {
                setAdvancedFilters({})
                setPage(1)
              }}
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleStatus('ALL')}
              aria-pressed={isStatusActive('ALL')}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${isStatusActive('ALL')
                ? 'bg-primary-solid text-white'
                : 'border border-line bg-surface text-muted hover:text-ink'
                }`}
            >
              الكل
            </button>
            {quickFilters
              .filter((s): s is string => Boolean(s) && s !== 'null' && s !== 'undefined' && s.trim() !== '')
              .map((s) => (
                <button
                  key={s}
                  onClick={() => handleStatus(s)}
                  aria-pressed={isStatusActive(s)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${isStatusActive(s)
                    ? 'bg-primary-solid text-white'
                    : 'border border-line bg-surface text-muted hover:text-ink'
                    }`}
                >
                  {getStatusLabel(s)}
                </button>
              ))}
            <button
              onClick={() => handleStatus('UNREAD')}
              aria-pressed={isStatusActive('UNREAD')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${isStatusActive('UNREAD')
                ? 'bg-primary-solid text-white'
                : 'border border-line bg-surface text-muted hover:text-ink'
                }`}
            >
              غير مقروء
              {unreadCount > 0 && (
                <span className={`ms-0.5 rounded-md px-1.5 py-0.5 text-[10px] ${isStatusActive('UNREAD') ? 'bg-canvas/20 text-ink' : 'bg-primary-soft text-primary-ink'}`}>
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          {paginated.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-50">
                <Users size={32} className="text-muted" />
              </div>
              <p className="text-lg font-medium text-ink">لا يوجد عملاء</p>
              <p className="mt-1 text-sm text-zinc-500">لم يتم العثور على أي بيانات تطابق معايير البحث.</p>
            </div>
          ) : (
            <div className="overflow-auto max-h-[calc(100vh-280px)] custom-scrollbar">
              <table className="w-full text-start text-sm whitespace-nowrap">
                <thead className="sticky top-0 z-10 bg-surface shadow-sm">
                  <tr className="border-b border-line bg-zinc-100 text-muted">
                    <th className="w-12 px-6 py-4">
                      <div className="flex items-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer rounded border-zinc-300 bg-zinc-100 text-primary-ink focus:ring-primary focus:ring-offset-white"
                          checked={allPageSelected}
                          ref={(input) => {
                            if (input) input.indeterminate = somePageSelected
                          }}
                          onChange={handleHeaderCheckbox}
                        />
                      </div>
                    </th>
                    {allAvailableColumns.filter(c => visibleColumns.includes(c.id)).map(col => (
                      <th
                        key={col.id}
                        className="px-6 py-4 font-semibold cursor-pointer hover:text-ink transition group"
                        onClick={() => {
                          if (currentSortField === col.id) {
                            updateMultipleQueryStrings({
                              sortDir: currentSortDir === 'asc' ? 'desc' : 'asc'
                            })
                          } else {
                            updateMultipleQueryStrings({
                              sortField: col.id,
                              sortDir: 'desc'
                            })
                          }
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span>{col.label}</span>
                          <ArrowUpDown size={14} className={`transition ${currentSortField === col.id ? 'text-primary-ink opacity-100' : 'opacity-30 group-hover:opacity-100'}`} />
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {paginated.map((lead) => {
                    const isSelected = selectedIds.has(lead.id)
                    return (
                      <tr
                        key={lead.id}
                        className={`group transition hover:bg-zinc-50 ${isSelected ? 'bg-primary-soft/60' : ''
                          }`}
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelect(lead.id)}
                              className="h-4 w-4 cursor-pointer rounded border-zinc-300 bg-zinc-100 text-primary-ink focus:ring-primary focus:ring-offset-white"
                            />
                          </div>
                        </td>
                        {allAvailableColumns.filter(c => visibleColumns.includes(c.id)).map(col => {
                          if (col.id === 'lead_name') {
                            const isUnread = !lead.is_read && !optimisticRead.has(lead.id)
                            return (
                              <td key={col.id} className="px-6 py-4">
                                <Link prefetch={false} 
                                  href={`/leads/${lead.id}`} 
                                  className="flex items-center gap-3 group"
                                  onClick={() => {
                                    if (isUnread) {
                                      setOptimisticRead(prev => new Set(prev).add(lead.id))
                                      markLeadAsRead(lead.id)
                                    }
                                  }}
                                >
                                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition group-hover:scale-105 ${isUnread ? 'bg-gradient-to-br from-red-500/20 to-red-500/5 ring-1 ring-red-500/40 group-hover:ring-red-500/60' : 'bg-gradient-to-br from-primary/20 to-primary/5 ring-1 ring-primary/20 group-hover:ring-primary/40'}`}>
                                    <span className={`font-bold ${isUnread ? 'text-red-700' : 'text-primary-ink'}`}>{initials(lead.lead_name)}</span>
                                  </div>
                                  <div>
                                    <div className={`font-bold transition ${isUnread ? 'text-red-700 group-hover:text-red-700' : 'text-ink group-hover:text-primary-ink'}`}>
                                      {lead.lead_name}
                                      {isUnread && <span className="ml-2 inline-flex h-2 w-2 rounded-full bg-red-500"></span>}
                                    </div>
                                    <div className="mt-0.5 text-xs text-zinc-500">تمت الإضافة {fmtDate(lead.created_at)}</div>
                                  </div>
                                </Link>
                              </td>
                            )
                          }
                          if (col.id === 'unified_phone') {
                            const rawPhone = lead.unified_phone
                            return (
                              <td key={col.id} className="px-6 py-4">
                                {rawPhone ? (
                                  <a
                                    href={`tel:${formatPhoneDisplay(rawPhone).replace(/[^\d+]/g, '')}`}
                                    onClick={() => logPhoneCallInteraction(lead.id, lead.lead_name)}
                                    className="flex w-fit items-center gap-2 text-blue-700 transition-colors hover:text-blue-700 cursor-pointer group/phone"
                                    dir="ltr"
                                    title="اتصال"
                                  >
                                    <Phone size={14} className="text-blue-700/70 transition-colors group-hover/phone:text-blue-300" />
                                    <span>{formatPhoneDisplay(rawPhone)}</span>
                                  </a>
                                ) : (
                                  <span className="text-zinc-500">—</span>
                                )}
                              </td>
                            )
                          }
                          if (col.id === 'lead_status') {
                            return (
                              <td key={col.id} className="px-6 py-4">
                                <span className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold ring-1 ${statusStyle(lead.lead_status)}`}>
                                  {getStatusLabel(lead.lead_status)}
                                </span>
                              </td>
                            )
                          }
                          if (col.id === 'lead_source') return <td key={col.id} className="px-6 py-4 text-muted">{lead.lead_source || '—'}</td>
                          if (col.id === 'owner_id') {
                            return (
                              <td key={col.id} className="px-6 py-4">
                                <div className="flex items-center gap-2 text-zinc-700">
                                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-50 text-[10px] font-bold text-muted ring-1 ring-line">{initials(lead.owner?.full_name ?? null)}</div>
                                  <span className="text-xs">{lead.owner?.full_name || 'غير محدد'}</span>
                                </div>
                              </td>
                            )
                          }
                          if (col.id === 'last_contact_date') {
                            return (
                              <td key={col.id} className="px-6 py-4 text-muted">
                                <div className="flex items-center gap-2">
                                  <Calendar size={14} className="opacity-50" />
                                  <span>{fmtDate(lead.last_contact_date)}</span>
                                </div>
                              </td>
                            )
                          }
                          if (col.id === 'updated_at') {
                            return (
                              <td key={col.id} className="px-6 py-4 text-muted">
                                <div className="flex items-center gap-2">
                                  <Clock size={14} className="opacity-50" />
                                  <span dir="ltr">{lead.updated_at ? new Date(lead.updated_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</span>
                                </div>
                              </td>
                            )
                          }
                          if (col.id === 'created_at') {
                            return (
                              <td key={col.id} className="px-6 py-4 text-muted">
                                <span dir="ltr">{fmtDate(lead.created_at)}</span>
                              </td>
                            )
                          }
                          if (col.isCustom && col.fieldName) {
                            return <td key={col.id} className="px-6 py-4 text-muted">{String(lead.custom_data?.[col.fieldName] || '—')}</td>
                          }
                          return null;
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="mt-6 flex flex-col items-center justify-between gap-4 sm:flex-row">
            <p className="text-sm text-muted">
              إظهار <span className="font-semibold text-ink">{(currentPage - 1) * PAGE_SIZE + 1}</span>{' '}
              إلى <span className="font-semibold text-ink">{Math.min(currentPage * PAGE_SIZE, totalLeads)}</span>{' '}
              من أصل <span className="font-semibold text-ink">{totalLeads}</span> عميل
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage(Math.max(1, currentPage - 1))}
                disabled={currentPage === 1}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none disabled:opacity-50"
              >
                <ChevronRight size={18} />
              </button>

              {/* Simple page numbers */}
              {Array.from({ length: totalPages }).map((_, i) => {
                // simple windowing for pages
                if (
                  totalPages > 7 &&
                  i !== 0 &&
                  i !== totalPages - 1 &&
                  Math.abs(i + 1 - currentPage) > 1
                ) {
                  if (i + 1 === currentPage - 2 || i + 1 === currentPage + 2) {
                    return <span key={i} className="text-zinc-500">...</span>
                  }
                  return null
                }

                return (
                  <button
                    key={i}
                    onClick={() => setPage(i + 1)}
                    className={`flex h-9 min-w-[36px] items-center justify-center rounded-lg border px-2 text-sm font-semibold transition ${currentPage === i + 1
                      ? 'border-primary bg-primary-soft text-primary-ink'
                      : 'border-line bg-surface text-muted hover:bg-zinc-50 hover:text-ink'
                      }`}
                  >
                    {i + 1}
                  </button>
                )
              })}

              <button
                onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                disabled={currentPage === totalPages}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none disabled:opacity-50"
              >
                <ChevronLeft size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}