import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { can, getRequestSupabase, getSessionContext } from '@/lib/auth/session'
import { getCachedSystemFields } from '@/lib/services/systemFields'
import { applyLeadFilters, leadSort, resolveTeamMembers } from '@/lib/leads/filters'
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
  const [{ data: settingData }, rawFields, teamMemberIds] = await Promise.all([
    (supabase as any)
      .from('system_settings')
      .select('value')
      .eq('key', 'hide_rejected_leads')
      .maybeSingle(),
    getCachedSystemFields('LEADS', ctx.tenantId),
    resolveTeamMembers(supabase, searchParams),
  ])
  const hideRejectedLeads = settingData?.value === true
  
  const roleName = profile.dynamic_role_name || ''
  const isCeoOrViceCeo = roleName === 'الرئيس التنفيذي' || roleName === 'نائبة الرئيس التنفيذي'

  // ── Parse Search Params ────────────────────────────────────────────────────
  const PAGE_SIZE = 50
  const pageParam = typeof searchParams.page === 'string' ? parseInt(searchParams.page, 10) : 1
  const page = isNaN(pageParam) || pageParam < 1 ? 1 : pageParam
  const unreadOnly = searchParams.unread === 'true'

  const from = (page - 1) * PAGE_SIZE
  const to = from + PAGE_SIZE - 1

  // ── Query Builder Helper ───────────────────────────────────────────────────
  // We extract this to reuse it for the main query and the status counts query.
  // Same filters as the Excel export (lib/leads/filters).
  const filterCtx = { searchParams, teamMemberIds, hideRejectedLeads, isCeoOrViceCeo }
  const applyFilters = (q: any, skipStatus = false, skipUnread = false) =>
    applyLeadFilters(q, filterCtx, { skipStatus, skipUnread })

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
  
  // Sort column comes from the URL: only known columns, anything else -> created_at.
  const sort = leadSort(searchParams)
  query = query.order(sort.column, { ascending: sort.ascending, nullsFirst: false })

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
