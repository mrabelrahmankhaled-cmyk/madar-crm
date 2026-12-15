import { redirect } from 'next/navigation'
import { can, getRequestSupabase, getSessionContext } from '@/lib/auth/session'
import { startOfWeek, startOfMonth } from 'date-fns'
import ReportsClient from './ReportsClient'
import { DEFAULT_DASHBOARD_CONFIGS, computeDashboardData, type ChartConfig } from '@/lib/reports/dashboard'
import type { AppRole } from '@/types/database'

export const metadata = {
  title: 'التقارير والإحصائيات',
  description: 'لوحة القيادة والتقارير المباشرة',
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: { period?: string, country?: string, branch?: string, team?: string, employee?: string }
}) {
  const supabase = getRequestSupabase()

  // Role / permission / scope: one cached call shared with the layout.
  const ctx = await getSessionContext()
  if (!ctx) redirect('/login')
  if (!ctx.profile) redirect('/locked')
  const user = { id: ctx.userId }
  const hasViewReports = can(ctx, 'view_reports')
  if (!hasViewReports) {
    redirect('/leads')
  }

  const validIds = ctx.scopeIds.length > 0 ? ctx.scopeIds : [user.id]

  // In parallel: report-specific profile fields (dashboard config, team ->
  // branch -> country) and the hierarchy of everyone in scope (for filters).
  const [{ data: profile }, { data: profilesHierarchy }] = await Promise.all([
    supabase
      .from('profiles')
      .select('role, dashboard_config, team_id, teams(branch_id, branches(country_id)), dynamic_role_id, roles(scope_level)')
      .eq('id', user.id)
      .single<any>(),
    supabase
      .from('profiles')
      .select('id, full_name, team_id, teams(id, name, branch_id, branches(id, name, country_id, countries(id, name)))')
      .in('id', validIds) as any,
  ])

  const userRole = profile?.role || 'SALES_REP'

  const initialConfigs = profile?.dashboard_config || []

  // Compute currentUserScope
  const t = Array.isArray(profile?.teams) ? profile.teams[0] : profile?.teams
  const b = t ? (Array.isArray(t.branches) ? t.branches[0] : t.branches) : null
  
  let scopeLevel = 'ALL'
  if (profile?.roles?.scope_level) {
    scopeLevel = profile.roles.scope_level
  } else if (profile?.role === 'BRANCH_MANAGER') {
    scopeLevel = 'BRANCH'
  } else if (profile?.role === 'SALES_REP') {
    scopeLevel = 'OWN'
  }
  
  const currentUserScope = {
    scope_level: scopeLevel,
    team_id: profile?.team_id || null,
    branch_id: t?.branch_id || null,
    country_id: b?.country_id || null,
    id: user.id
  }

  const period = searchParams.period || 'THIS_WEEK'
  const now = new Date()
  let startDate = new Date()
  if (period === 'TODAY') {
    startDate.setHours(0,0,0,0)
  } else if (period === 'THIS_WEEK') {
    startDate = startOfWeek(now, { weekStartsOn: 0 })
  } else if (period === 'THIS_MONTH') {
    startDate = startOfMonth(now)
  } else if (period === 'ALL') {
    startDate = new Date(0)
  } else {
    startDate = startOfWeek(now, { weekStartsOn: 0 })
  }
  const startDateIso = startDate.toISOString()


  // Fetch full hierarchy for valid users to build filters
  
  // Apply URL filters to compute final filteredIds
  let filteredIds = validIds
  if (profilesHierarchy) {
    filteredIds = profilesHierarchy.filter((p: any) => {
      const t = Array.isArray(p.teams) ? p.teams[0] : p.teams
      const b = t ? (Array.isArray(t.branches) ? t.branches[0] : t.branches) : null
      const c = b ? (Array.isArray(b.countries) ? b.countries[0] : b.countries) : null
      
      if (searchParams.employee && searchParams.employee !== 'ALL' && p.id !== searchParams.employee) return false
      if (searchParams.team && searchParams.team !== 'ALL' && t?.id !== searchParams.team) return false
      if (searchParams.branch && searchParams.branch !== 'ALL' && b?.id !== searchParams.branch) return false
      if (searchParams.country && searchParams.country !== 'ALL' && c?.id !== searchParams.country) return false
      return true
    }).map((p: any) => p.id)
  }
  if (filteredIds.length === 0) filteredIds = ['00000000-0000-0000-0000-000000000000'] // dummy id if empty

  // 1. Fetch KPIs
  // Dashboard widgets: computed here with the page (were one browser request
  // per widget after load). Same configs and owner filter the client uses.
  const widgetConfigs: ChartConfig[] = (Array.isArray(initialConfigs) && initialConfigs.length > 0
    ? (initialConfigs as ChartConfig[])
    : DEFAULT_DASHBOARD_CONFIGS
  ).map((c) => ({ ...c, ownerIds: filteredIds }))

  const [leadsCountRes, usersCountRes, actionsCountRes, systemFieldsRes, callsCountRes, perfRes, initialChartResults] = await Promise.all([
    supabase.from('leads').select('id', { count: 'exact', head: true }).in('owner_id', filteredIds).gte('created_at', startDateIso),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).in('id', filteredIds),
    supabase.from('audit_logs').select('id', { count: 'exact', head: true }).gte('created_at', startDateIso).in('user_id', filteredIds),
    supabase.from('system_fields').select('field_name, field_label, field_type').eq('module', 'LEADS').eq('is_active', true).order('display_order', { ascending: true }),
    supabase.from('audit_logs').select('id', { count: 'exact', head: true }).eq('action', 'PHONE_CALL').gte('created_at', startDateIso).in('user_id', filteredIds),
    // Employee performance: one grouped query for everyone (was 4 count queries per employee).
    (supabase as any).rpc('get_team_performance', { p_user_ids: filteredIds, p_from: startDateIso }),
    computeDashboardData(supabase, user.id, widgetConfigs),
  ])

  // Removed Activity Feed Query

  // 3. Fetch Employee Performance
  const { data: perfRows, error: perfError } = perfRes
  if (perfError) console.error('[reports] get_team_performance failed:', perfError.message)

  const performanceMap = new Map<string, { id: string; name: string; calls: number; whatsapp: number; assignedLeads: number }>()
  for (const r of (perfRows ?? []) as Array<{ user_id: string; full_name: string; assigned_leads: number; calls: number; whatsapp: number }>) {
    performanceMap.set(r.user_id, {
      id: r.user_id,
      name: r.full_name,
      calls: Number(r.calls) || 0,
      whatsapp: Number(r.whatsapp) || 0,
      assignedLeads: Number(r.assigned_leads) || 0,
    })
  }

  let employeePerformance = Array.from(performanceMap.values())
    .sort((a, b) => (b.calls + b.whatsapp + b.assignedLeads) - (a.calls + a.whatsapp + a.assignedLeads))

  // Pass everything to the Client Component
  return (
    <ReportsClient 
      kpis={{
        totalLeads: leadsCountRes.count || 0,
        totalUsers: usersCountRes.count || 0,
        weeklyActions: actionsCountRes.count || 0,
        totalCalls: callsCountRes.count || 0
      }}
      systemFields={systemFieldsRes.data || []}
      employeePerformance={employeePerformance}
      profilesHierarchy={profilesHierarchy || []}
      currentPeriod={period}
      currentCountry={searchParams.country || 'ALL'}
      currentBranch={searchParams.branch || 'ALL'}
      currentTeam={searchParams.team || 'ALL'}
      currentEmployee={searchParams.employee || 'ALL'}
      filteredIds={filteredIds}
      userRole={userRole}
      initialConfigs={initialConfigs}
      initialChartResults={initialChartResults}
      currentUserScope={currentUserScope}
    />
  )
}
