import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getCachedSystemFields } from '@/lib/services/systemFields'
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
  const supabase = createClient()

  // ── Resolve current user role ──────────────────────────────────────────────
  const { data: { user } } = await supabase.auth.getUser()
  const { data: profile } = user
    ? await supabase
        .from('profiles')
        .select('full_name, role, roles(scope_level, name)')
        .eq('id', user.id)
        .single<any>()
    : { data: null }

  // ── Fetch global setting ───────────────────────────────────────────────────
  const { data: settingData } = await (supabase as any)
    .from('system_settings')
    .select('value')
    .eq('key', 'hide_rejected_leads')
    .maybeSingle()
  
  const hideRejectedLeads = settingData?.value === true
  
  const roleName = profile?.roles?.[0]?.name || profile?.roles?.name || ''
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

  // ── Resolve Team Filter if present ──────────────────────────────────────
  const teamIdParam = typeof searchParams.adv_team_id === 'string' ? searchParams.adv_team_id : ''
  let teamMemberIds: string[] | null = null
  if (teamIdParam) {
    const { data: teamProfiles } = await supabase
      .from('profiles')
      .select('id')
      .eq('team_id', teamIdParam)
    teamMemberIds = (teamProfiles || []).map((p: any) => p.id)
  }

  // ── Query Builder Helper ───────────────────────────────────────────────────
  // We extract this to reuse it for the main query and the status counts query.
  function applyFilters(q: any, skipStatus = false, skipUnread = false) {
    let base = q.is('deleted_at', null)

    if (search.trim() !== '') {
      const qs = `%${search.trim()}%`
      base = base.or(`lead_name.ilike.${qs},unified_phone.ilike.${qs}`)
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
            base = base.ilike(`custom_data->>${fieldName}`, `${val}%`)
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
          base = base.ilike(`custom_data->>${fieldName}`, `${val}%`)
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
  
  if (sortField.startsWith('custom_')) {
    query = query.order('created_at', { ascending: sortDir === 'asc', nullsFirst: false })
  } else {
    query = query.order(sortField, { ascending: sortDir === 'asc', nullsFirst: false })
  }

  // ── Fetch system fields (cached for 1 hour, auto-invalidated on admin edits) ──
  const rawFields = await getCachedSystemFields('LEADS')

  // ── Fire scope RPCs + permission RPCs in parallel (no user data, safe) ──────
  const [
    { data: rawScope },
    { data: rawTransferScope },
    { data: canDeleteClient },
    { data: canExportClient },
    { data: canImportClient },
    { data: canTransferClient },
    { data: canCreateClient },
    { data: canEditClient },
  ] = await Promise.all([
    (supabase.rpc as any)('get_users_in_my_scope', { p_user_id: user?.id }),
    (supabase.rpc as any)('get_transfer_users_in_my_scope', { p_user_id: user?.id }),
    (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'export_excel' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'import_excel' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'transfer_leads' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'add_clients' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'edit_clients' }),
  ])

  // ── Build scope ID lists ────────────────────────────────────────────────
  let scopeIds: string[] = []
  if (rawScope && Array.isArray(rawScope)) {
    scopeIds = rawScope.map((item: any) => typeof item === 'string' ? item : item.get_users_in_my_scope || Object.values(item)[0])
  }
  const validIds = scopeIds.length > 0 ? scopeIds : [user?.id]

  let transferScopeIds: string[] = []
  if (rawTransferScope && Array.isArray(rawTransferScope)) {
    transferScopeIds = rawTransferScope.map((item: any) => typeof item === 'string' ? item : item.get_transfer_users_in_my_scope || Object.values(item)[0])
  }
  const validTransferIds = transferScopeIds.length > 0 ? transferScopeIds : [user?.id]

  // ── Derive statusOptions (needed below) ────────────────────────────────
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
  const unreadPromise = applyFilters(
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
        userRole={profile?.role ?? 'SALES_REP'}
        currentUser={{
          id: user?.id || '',
          full_name: profile?.full_name || '',
          role: profile?.role || 'SALES_REP',
          data_scope_level: profile?.roles?.scope_level || (profile?.role === 'BRANCH_MANAGER' ? 'BRANCH' : (profile?.role === 'SALES_REP' ? 'OWN' : 'ALL'))
        }}
        profiles={rawProfiles ?? []}
        transferProfiles={rawTransferProfiles ?? []}
        teams={teamsRes.data ?? []}
        serverStatusCounts={serverStatusCounts}
        serverUnreadCount={unreadRes.count || 0}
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
