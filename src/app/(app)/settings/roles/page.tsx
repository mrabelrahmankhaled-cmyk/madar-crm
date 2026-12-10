import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import RolesMatrixClient from './RolesMatrixClient'

export const metadata = {
  title: 'إدارة الأدوار والصلاحيات',
}

export type DbRole = { id: string, name: string, scope_level: string }
export type DbPermission = { id: string, name: string, description: string | null }
export type DbRolePermission = { role_id: string, permission_id: string }

export default async function RolesPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Check manage_roles permission
  const { data: hasPerm } = await supabase.rpc('has_permission', { req_permission: 'manage_roles' })
  if (!hasPerm) {
    // Fallback for legacy admin
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (!profile || profile.role !== 'ADMIN') {
      redirect('/')
    }
  }

  // Fetch Roles, Permissions, and the mapping
  const { data: roles } = await supabase.from('roles').select('*').order('created_at', { ascending: true })
  const { data: permissions } = await supabase.from('permissions').select('*').order('name', { ascending: true })
  const { data: rolePermissions } = await supabase.from('role_permissions').select('*')

  return (
    <RolesMatrixClient 
      initialRoles={roles || []}
      initialPermissions={permissions || []}
      initialRolePermissions={rolePermissions || []}
    />
  )
}
