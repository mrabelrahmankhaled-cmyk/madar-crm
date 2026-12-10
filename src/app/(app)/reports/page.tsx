import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { startOfWeek, startOfMonth } from 'date-fns'
import ReportsClient from './ReportsClient'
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
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: hasViewReports } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_reports' })
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, dashboard_config, team_id, teams(branch_id, branches(country_id)), dynamic_role_id, roles(scope_level)')
    .eq('id', user.id)
    .single<any>()

  const userRole = profile?.role || 'SALES_REP'
  const canViewReports = !!hasViewReports

  if (!canViewReports) {
    redirect('/leads')
  }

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


  // 0. Get Scope
  const { data: rawScope, error: scopeError } = await (supabase.rpc as any)('get_users_in_my_scope', { p_user_id: user.id })
  let scopeIds: string[] = []
  if (rawScope && Array.isArray(rawScope)) {
    // Handle both flat arrays and arrays of objects { get_users_in_my_scope: 'uuid' }
    scopeIds = rawScope.map((item: any) => typeof item === 'string' ? item : item.get_users_in_my_scope || Object.values(item)[0])
  }
  const validIds = scopeIds.length > 0 ? scopeIds : [user.id]

  // Fetch full hierarchy for valid users to build filters
  const { data: profilesHierarchy } = await supabase.from('profiles').select('id, full_name, team_id, teams(id, name, branch_id, branches(id, name, country_id, countries(id, name)))').in('id', validIds)
  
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
  const [leadsCountRes, usersCountRes, actionsCountRes, systemFieldsRes, callsCountRes] = await Promise.all([
    supabase.from('leads').select('id', { count: 'exact', head: true }).in('owner_id', filteredIds).gte('created_at', startDateIso),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).in('id', filteredIds),
    supabase.from('audit_logs').select('id', { count: 'exact', head: true }).gte('created_at', startDateIso).in('user_id', filteredIds),
    supabase.from('system_fields').select('field_name, field_label, field_type').eq('module', 'LEADS').eq('is_active', true).order('display_order', { ascending: true }),
    supabase.from('audit_logs').select('id', { count: 'exact', head: true }).eq('action', 'PHONE_CALL').gte('created_at', startDateIso).in('user_id', filteredIds)
  ])

  // Removed Activity Feed Query

  // 3. Fetch Employee Performance
  const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', filteredIds)
  
  const performanceMap = new Map()
  if (profiles) {
    await Promise.all(profiles.map(async (p: any) => {
      // Fetch assigned leads count (already scoped by RLS, but we filter by specific user)
      const { count: leadsCount } = await supabase
        .from('leads')
        .select('*', { count: 'exact', head: true })
        .eq('owner_id', p.id)
        .gte('created_at', startDateIso)

      // Fetch calls count
      const { count: callsCount } = await supabase
        .from('audit_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', p.id)
        .eq('action', 'PHONE_CALL')
        .gte('created_at', startDateIso)

      // Fetch whatsapp count (action = WHATSAPP_CHAT)
      const { count: waChatCount } = await supabase
        .from('audit_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', p.id)
        .eq('action', 'WHATSAPP_CHAT')
        .gte('created_at', startDateIso)
        
      // Fetch whatsapp count from UPDATE logs (action = UPDATE, details->>message ilike %واتساب%)
      const { count: waUpdateCount } = await supabase
        .from('audit_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', p.id)
        .eq('action', 'UPDATE')
        .ilike('details->>message', '%واتساب%')
        .gte('created_at', startDateIso)

      performanceMap.set(p.id, {
        id: p.id,
        name: p.full_name,
        calls: callsCount || 0,
        whatsapp: (waChatCount || 0) + (waUpdateCount || 0),
        assignedLeads: leadsCount || 0
      })
    }))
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
      currentUserScope={currentUserScope}
    />
  )
}
