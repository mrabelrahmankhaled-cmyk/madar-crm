import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import TeamClient from './TeamClient'
import type { AppRole } from '@/types/database'
import { getTenantAdmin } from '@/lib/supabase/tenant'
import { fetchMySubscription } from '@/lib/billing/subscription'

export const metadata = {
  title: 'إدارة فريق العمل',
  description: 'لوحة التحكم في صلاحيات المستخدمين والفرق وتعيين الأدوار.',
}

export type TeamMember = {
  id: string
  full_name: string
  email: string
  role: AppRole // Legacy fallback if needed, but not strictly required
  dynamic_role_id: string | null
  country_id: string | null
  branch_id: string | null
  team_id: string | null
  is_active: boolean
  created_at: string
}

export type DbRole = { id: string, name: string, scope_level: string }
export type DbCountry = { id: string, name: string }
export type DbBranch = { id: string, name: string, country_id: string }
export type DbTeam = { id: string, name: string, branch_id: string }

export type DbPermission = { id: string, name: string, description: string | null }
export type DbRolePermission = { role_id: string, permission_id: string }

export default async function TeamPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Check manage_users permission
  const { data: hasPerm } = await supabase.rpc('has_permission', { req_permission: 'manage_users' })
  if (!hasPerm) {
    // Fallback logic
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (!profile || profile.role !== 'ADMIN') {
      redirect('/leads')
    }
  }

  // Fetch profiles with new relational fields
  const { data: rawProfiles } = await supabase
    .from('profiles')
    .select('id, full_name, role, dynamic_role_id, country_id, branch_id, team_id, is_active, created_at')
    .order('created_at', { ascending: false })

  // Fetch reference data for dynamic assignments
  const { data: roles } = await supabase.from('roles').select('id, name, scope_level').order('scope_level', { ascending: true })
  const { data: countries } = await supabase.from('countries').select('id, name')
  const { data: branches } = await supabase.from('branches').select('id, name, country_id')
  const { data: teams } = await supabase.from('teams').select('id, name, branch_id')
  const { data: permissions } = await supabase.from('permissions').select('id, name, description')
  const { data: rolePermissions } = await supabase.from('role_permissions').select('role_id, permission_id')

  // Fetch emails using Service Role Key to provide full Admin context
  const supabaseAdmin = (await getTenantAdmin()).admin as any

  const { data: authData } = await supabaseAdmin.auth.admin.listUsers()
  const authUsers = authData?.users || []

  const team: TeamMember[] = (rawProfiles || []).map((p: any) => {
    const authUser = authUsers.find((u: any) => u.id === p.id)
    return {
      id: p.id,
      full_name: p.full_name || 'بدون اسم',
      email: authUser?.email || '—',
      role: p.role,
      dynamic_role_id: p.dynamic_role_id,
      country_id: p.country_id,
      branch_id: p.branch_id,
      team_id: p.team_id,
      is_active: p.is_active ?? true,
      created_at: p.created_at,
    }
  })

  const subscription = await fetchMySubscription(supabase)
  const seatInfo = subscription
    ? { used: subscription.seats_used, limit: subscription.seat_limit, isTenantAdmin: subscription.is_tenant_admin }
    : null

  return (
    <TeamClient 
      seatInfo={seatInfo}
      initialTeam={team} 
      roles={roles || []} 
      countries={countries || []}
      branches={branches || []}
      teams={teams || []}
      permissions={permissions || []}
      rolePermissions={rolePermissions || []}
    />
  )
}
