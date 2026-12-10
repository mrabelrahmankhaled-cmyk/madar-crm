import { createClient } from '@/lib/supabase/server'

/**
 * Privilege-escalation guards for user-management actions that run with the
 * service-role key (which bypasses RLS).
 *
 * "Privileged" = legacy ADMIN role, or the `manage_roles` permission
 * (e.g. CEO / deputy CEO roles). Holders of only `manage_users` (e.g. HR)
 * keep managing regular employees exactly as before, but can NOT:
 *   1. edit, reset the password of, or delete a privileged account,
 *   2. change their own role,
 *   3. assign a role that carries `manage_roles` (full control) to anyone,
 *   4. change the legacy `role` column (ADMIN / SALES_REP ...).
 *
 * Returns an Arabic error message to show the user, or null when allowed.
 */
export async function checkUserAdminAction(opts: {
  targetUserId?: string
  /** undefined = not changing the dynamic role */
  newDynamicRoleId?: string | null
  changesLegacyRole?: boolean
}): Promise<string | null> {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'غير مصرح.'

  const { data: caller } = await supabase
    .from('profiles')
    .select('id, role, dynamic_role_id')
    .eq('id', user.id)
    .single()
  const { data: callerCanManageRoles } = await supabase.rpc('has_permission', {
    req_permission: 'manage_roles',
  })
  const callerPrivileged = caller?.role === 'ADMIN' || callerCanManageRoles === true
  if (callerPrivileged) return null

  if (opts.changesLegacyRole) {
    return 'تغيير نوع الحساب (Admin / Sales Rep) متاح للمدير العام فقط.'
  }

  if (opts.targetUserId) {
    const { data: target } = await supabase
      .from('profiles')
      .select('id, role, dynamic_role_id')
      .eq('id', opts.targetUserId)
      .single()

    if (target) {
      if (target.role === 'ADMIN' || (await roleHasManageRoles(supabase, target.dynamic_role_id))) {
        return 'لا يمكنك تعديل أو حذف حساب إداري. تواصل مع المدير العام.'
      }

      const changingOwnRole =
        target.id === user.id &&
        opts.newDynamicRoleId !== undefined &&
        (opts.newDynamicRoleId || null) !== (target.dynamic_role_id || null)
      if (changingOwnRole) {
        return 'لا يمكنك تغيير الدور الخاص بحسابك.'
      }
    }
  }

  if (opts.newDynamicRoleId && (await roleHasManageRoles(supabase, opts.newDynamicRoleId))) {
    return 'هذا الدور يمنح تحكماً كاملاً في النظام، ولا يمكن تعيينه إلا من المدير العام.'
  }

  return null
}

/** True when the given dynamic role grants the `manage_roles` permission. */
async function roleHasManageRoles(supabase: any, roleId: string | null | undefined): Promise<boolean> {
  if (!roleId) return false
  const { data } = await supabase
    .from('role_permissions')
    .select('permission_id, permissions!inner(name)')
    .eq('role_id', roleId)
    .eq('permissions.name', 'manage_roles')
    .limit(1)
  return Array.isArray(data) && data.length > 0
}
