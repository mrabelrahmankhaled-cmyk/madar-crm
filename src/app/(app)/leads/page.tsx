import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { can, getRequestSupabase, getSessionContext } from '@/lib/auth/session'
import { getCachedSystemFields } from '@/lib/services/systemFields'
import { buildLeadSearchOrFilter, escapeLike } from '@/lib/search/leadSearch'
import LeadsPageClient from './LeadsPageClient'
import type { Lead, SystemField, AppRole } from '@/types/database'

export const metadata = {
  title: 'العملاء المحتملون',
  description: 'إدارة وتتبع عملائك المحتملين.',
}

// ─────────────────────────────────────────────────────────────────────────────
//  Type for a lead row with joined owner name
// ─────────────────────────────────────────────────────────────────────────────

export type LeadWithOwner = Lead & {
  owner: { full_name: string } | null
}

// ─────────────────────────────────────────────────────────────────────────────
//  Server Component
// ─────────────────────────────────────────────────────────────────────────────

export default async function LeadsPage({
  searchParams
}: {
  searchParams: { [key: string]: string | string[] | undefined }
}) {
  const supabase = getRequestSupabase()

  // Role, permissions and data scope: one cached call shared with the layout.
  const ctx = await getSessionContext()
  if (!ctx?.profile) redirect('/locked')
  const user = { id: ctx.userId }
  const profile = ctx.profile

  // Independent lookups in parallel: the hide-rejected setting, the field
  // config and (when filtering by team) the team's members.
  const teamIdParam = typeof searchParams.adv_team_id === 'string' ? searchParams.adv_team_id : ''
  const [{ data: settingData }, rawFields, teamMemberIds] = await Promise.all([
    (supabase as any)
      .from('system_settings')
      .select('value')
      .eq('key', 'hide_rejected_leads')
      .maybeSingle(),
    getCachedSystemFields('LEADS', ctx.tenantId),
    teamIdParam
      ? supabase.from('profiles').select('id').eq('team_id', teamIdParam)
          .then(({ data }: any) => ((data || []) as Array<{ id: string }>).map((p) => p.id))
      : Promise.resolve(null as string[] | null),
  ])
  const hideRejectedLeads = settingData?.value === true
  
  const roleName = profile.dynamic_role_name || ''
  const isCeoOrViceCeo = roleName === 'الرئيس التنفيذي' || roleName === 'نائبة الرئيس التنفيذي'

  // ── Parse Search Params ────────────────────────────────────────────────────
  const PAGE_SIZE = 50
  const pageParam = typeof searchParams.page === 'string' ? parseInt(searchParams.page, 10) : 1
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam
  const search = typeof searchParams.search === 'string' ? searchParams.search : ''
  const statusFilter = typeof searchParams.status === 'string' ? searchParams.status : 'ALL'
  const unreadOnly = searchParams.unread === 'true'

  const from = (page - 1) * PAGE_SIZE
  const to = from + PAGE_SIZE - 1

  // ── Query Builder Helper ───────────────────────────────────────────────────
  // We extract this to reuse it for the main query and the status counts query.
  function applyFilters(q: any, skipStatus = false, skipUnread = false) {
    let base = q.is('deleted_at', null)

    // Name or phone. Phone input ("+963 932-745", Arabic digits, …) is reduced
    // to digits like stored numbers; all user text is escaped for PostgREST/ILIKE.
    const searchFilter = buildLeadSearchOrFilter(search)
    if (searchFilter) {
      base = base.or(searchFilter)
    }

    if (!skipStatus && statusFilter !== 'ALL') {
      base = base.eq('lead_status', statusFilter)
    }

    if (!skipUnread && unreadOnly) {
      base = base.eq('is_read', false)
    }

    const transferDate = typeof searchParams.transfer_date === 'string' ? searchParams.transfer_date : ''
    if (transferDate) {
      base = base.gte('updated_at', `${transferDate}T00:00:00Z`).lte('updated_at', `${transferDate}T23:59:59Z`)
    }

    // Apply Advanced Filters
    for (const key of Object.keys(searchParams)) {
      if (key.startsWith('adv_')) {
        const fieldName = key.replace('adv_', '')
        // Field names come from the URL: only plain identifiers reach the query.
        if (!/^[A-Za-z0-9_]{1,64}$/.test(fieldName)) continue
        const val = typeof searchParams[key] === 'string' ? searchParams[key] as string : ''
        if (!val) continue

        if (fieldName === 'lead_source') {
          base = base.eq('lead_source', val)
        } else if (fieldName === 'team_id') {
          if (teamMemberIds && teamMemberIds.length > 0) {
            base = base.in('owner_id', teamMemberIds)
          } else {
            base = base.eq('owner_id', '00000000-0000-0000-0000-000000000000')
          }
        } else if (fieldName === 'owner_id') {
          base = base.eq('owner_id', val)
        } else if (fieldName === 'created_at') {
          base = base.gte('created_at', `${val}T00:00:00Z`).lte('created_at', `${val}T23:59:59Z`)
        } else if (fieldName === 'updated_at') {
          base = base.gte('updated_at', `${val}T00:00:00Z`).lte('updated_at', `${val}T23:59:59Z`)
        } else if (fieldName === 'last_contact_date') {
          base = base.gte('last_contact_date', `${val}T00:00:00Z`).lte('last_contact_date', `${val}T23:59:59Z`)
        } else if (fieldName === 'account_type') {
          if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
            base = base.or('custom_data->>account_type.ilike.حساب حقيقي%,lead_status.ilike.%حساب حقيقي%')
          } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
            base = base.or('custom_data->>account_type.ilike.حساب تجريبي%,lead_status.ilike.%حساب تجريبي%')
          } else {
            base = base.ilike(`custom_data->>${fieldName}`, `${escapeLike(val)}%`)
          }
        } else if (fieldName === 'lead_status') {
          if (val === 'null' || !val) {
            base = base.is('lead_status', null)
          } else if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
            base = base.or('lead_status.ilike.%حساب حقيقي%,custom_data->>account_type.ilike.حساب حقيقي%')
          } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
            base = base.or('lead_status.ilike.%حساب تجريبي%,custom_data->>account_type.ilike.حساب تجريبي%')
          } else {
            base = base.eq('lead_status', val)
          }
        } else {
          base = base.ilike(`custom_data->>${fieldName}`, `${escapeLike(val)}%`)
        }
      }
    }
    
    // Hide rejected leads if setting is enabled and user is not CEO/Vice CEO
    if (hideRejectedLeads && !isCeoOrViceCeo) {
      base = base.neq('lead_status', 'مرفوض')
    }
    
    return base
  }

  // ── Fetch leads (RLS auto-filters by role) ─────────────────────────────────
  let query = applyFilters(
    supabase
      .from('leads')
      .select(`
        id,
        lead_name,
        unified_phone,
        lead_status,
        lead_source,
        last_contact_date,
        custom_data,
        owner_id,
        created_at,
        updated_at,
        owner:profiles!owner_id ( full_name )
      `, { count: 'exact' })
  )

  // Support basic sorting from URL if present
  const sortField = typeof searchParams.sortField === 'string' ? searchParams.sortField : 'created_at'
  const sortDir = typeof searchParams.sortDir === 'string' ? searchParams.sortDir : 'desc'
  
  // Sort column comes from the URL: only known columns, anything else -> created_at.
  const SORTABLE = new Set(['created_at', 'updated_at', 'lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id'])
  const safeSortField = SORTABLE.has(sortField) ? sortField : 'created_at'
  query = query.order(safeSortField, { ascending: sortDir === 'asc', nullsFirst: false })

  // ── Fetch system fields (cached for 1 hour, auto-invalidated on admin edits) ──
  // Permissions and scope from the session context (were 8 separate RPCs).
  const canDeleteClient = can(ctx, 'delete_clients')
  const canExportClient = can(ctx, 'export_excel')
  const canImportClient = can(ctx, 'import_excel')
  const canTransferClient = can(ctx, 'transfer_leads')
  const canCreateClient = can(ctx, 'add_clients')
  const canEditClient = can(ctx, 'edit_clients')
  const validIds = ctx.scopeIds.length > 0 ? ctx.scopeIds : [user.id]
  const validTransferIds = ctx.transferScopeIds.length > 0 ? ctx.transferScopeIds : [user.id]

  const statusField = (rawFields as any[])?.find(f => f.field_name === 'lead_status')
  const statusOptions = (Array.isArray(statusField?.options) ? statusField.options : ['جديد', 'قيد التواصل', 'Closed Won']) as string[]

  // ── Build profile queries (depend on scope IDs from above) ────────────────
  const teamsPromise = supabase
    .from('teams')
    .select('id, name, branch_id')
    .order('name', { ascending: true })

  const profilesPromise = supabase
    .from('profiles')
    .select('id, full_name, role, team_id, teams(id, name), roles:dynamic_role_id(name)')
    .in('id', validIds)
    .order('full_name', { ascending: true })

  const transferProfilesPromise = supabase
    .from('profiles')
    .select('id, full_name, role, team_id, teams(id, name), roles:dynamic_role_id(name)')
    .in('id', validTransferIds)
    .order('full_name', { ascending: true })

  // ── Unread count query ───────────────────────────────────────────────────
  // With the "unread only" filter on, the unread count IS the list total:
  // reuse it instead of counting the same rows twice.
  const unreadPromise = unreadOnly
    ? Promise.resolve(null)
    : applyFilters(
        supabase.from('leads').select('id', { count: 'exact', head: true }),
        false, // don't skip status
        true   // skip unread filter
      ).eq('is_read', false)

  // ── Final data fetch: leads + profiles + unread + status counts + teams (parallel) ──
  const [
    { data: chunk, error, count },
    profilesRes,
    transferProfilesRes,
    unreadRes,
    { data: rawStatusCounts },
    teamsRes,
  ] = await Promise.all([
    query.range(from, to),
    profilesPromise,
    transferProfilesPromise,
    unreadPromise,
    (supabase.rpc as any)('get_lead_status_counts'),
    teamsPromise,
  ])

  const rawLeads: LeadWithOwner[] = (chunk as LeadWithOwner[]) || []
  const totalLeads = count || 0
  const unreadCount = unreadOnly ? totalLeads : ((unreadRes as any)?.count || 0)
  const rawProfiles = profilesRes.data
  const rawTransferProfiles = transferProfilesRes.data

  // Build status count map from the single RPC result
  const serverStatusCounts: Record<string, number> = {}
  if (Array.isArray(rawStatusCounts)) {
    for (const row of rawStatusCounts as Array<{ lead_status: string | null; count: number }>) {
      const rawKey = row.lead_status ? String(row.lead_status).trim() : ''
      const statusKey = !rawKey || rawKey === 'null' || rawKey === 'undefined' ? 'عميل جديد' : rawKey
      serverStatusCounts[statusKey] = (serverStatusCounts[statusKey] || 0) + Number(row.count)
    }
  }

  return (
    <Suspense fallback={<PageSkeleton />}>
      <LeadsPageClient
        initialLeads={(rawLeads ?? []) as LeadWithOwner[]}
        totalLeads={totalLeads}
        systemFields={(rawFields ?? []) as SystemField[]}
        userRole={profile.role ?? 'SALES_REP'}
        currentUser={{
          id: user.id,
          full_name: profile.full_name || '',
          role: profile.role || 'SALES_REP',
          data_scope_level: profile.scope_level || ((profile.role as string) === 'BRANCH_MANAGER' ? 'BRANCH' : (profile.role === 'SALES_REP' ? 'OWN' : 'ALL'))
        }}
        profiles={rawProfiles ?? []}
        transferProfiles={rawTransferProfiles ?? []}
        teams={teamsRes.data ?? []}
        serverStatusCounts={serverStatusCounts}
        serverUnreadCount={unreadCount}
        canDelete={!!canDeleteClient}
        canExport={!!canExportClient}
        canImport={!!canImportClient}
        canTransfer={!!canTransferClient}
        canCreate={canCreateClient}
        canEdit={canEditClient}
        roleName={roleName}
        isHideRejectedEnabled={hideRejectedLeads}
      />
    </Suspense>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Skeleton
// ─────────────────────────────────────────────────────────────────────────────

function PageSkeleton() {
  return (
    <div className="min-h-screen bg-canvas p-8 animate-pulse">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="h-8 w-56 rounded-lg bg-zinc-50" />
        <div className="grid grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-zinc-50" />
          ))}
        </div>
        <div className="h-12 rounded-xl bg-zinc-50" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-zinc-50" />
        ))}
      </div>
    </div>
  )
}
