'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

async function checkManageRolesStatus() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  const { data, error } = await supabase.rpc('has_permission', { req_permission: 'manage_roles' })
  if (error || !data) {
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
      if (profile && profile.role === 'ADMIN') return true
      return false
  }
  return data
}

export async function toggleRolePermission(roleId: string, permissionId: string, isGranted: boolean) {
  const hasPerm = await checkManageRolesStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_roles permission.' }

  const supabase = createClient() as any

  if (isGranted) {
    const { error } = await supabase.from('role_permissions').insert({ role_id: roleId, permission_id: permissionId })
    if (error && error.code !== '23505') { // Ignore unique violation if already exists
      console.error('[toggleRolePermission] Insert Error:', error.message)
      return { success: false, error: 'Failed to grant permission.' }
    }
  } else {
    const { error } = await supabase.from('role_permissions').delete().match({ role_id: roleId, permission_id: permissionId })
    if (error) {
      console.error('[toggleRolePermission] Delete Error:', error.message)
      return { success: false, error: 'Failed to revoke permission.' }
    }
  }

  revalidatePath('/settings/roles')
  return { success: true }
}

export async function updateRoleScope(roleId: string, scopeLevel: string) {
  const hasPerm = await checkManageRolesStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_roles permission.' }

  const supabase = createClient() as any

  const { error } = await supabase.from('roles').update({ scope_level: scopeLevel }).eq('id', roleId)

  if (error) {
    console.error('[updateRoleScope] Error:', error.message)
    return { success: false, error: 'Failed to update scope level.' }
  }

  revalidatePath('/settings/roles')
  return { success: true }
}

export async function getUserPermissionOverrides(userId: string) {
  const hasPerm = await checkManageRolesStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase
    .from('user_permissions')
    .select('permission_id, is_granted')
    .eq('user_id', userId)

  if (error) {
    console.error('[getUserPermissionOverrides] Error:', error.message)
    return { success: false, error: 'Failed to fetch overrides.' }
  }

  return { success: true, overrides: data }
}

export async function setUserPermissionOverride(userId: string, permissionId: string, isGranted: boolean | null) {
  const hasPerm = await checkManageRolesStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any

  if (isGranted === null) {
    const { error } = await supabase.from('user_permissions').delete().match({ user_id: userId, permission_id: permissionId })
    if (error) return { success: false, error: error.message }
  } else {
    const { error } = await supabase.from('user_permissions').upsert({ user_id: userId, permission_id: permissionId, is_granted: isGranted }, { onConflict: 'user_id,permission_id' })
    if (error) return { success: false, error: error.message }
  }

  revalidatePath('/settings/team')
  return { success: true }
}
