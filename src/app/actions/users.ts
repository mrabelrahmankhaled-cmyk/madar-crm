'use server'

import { createClient } from '@supabase/supabase-js'
import type { AppRole } from '@/types/database'
import { checkUserAdminAction } from '@/lib/auth/userAdminGuards'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export async function createUser(data: {
  fullName: string
  email: string
  password: string
  dynamic_role_id?: string
  country_id?: string
  branch_id?: string
  team_id?: string
}) {
  try {
    const hasPerm = await checkManageUsersPerm()
    if (!hasPerm) {
      return { success: false, error: 'ليس لديك صلاحية لإنشاء موظفين.' }
    }

    const guardError = await checkUserAdminAction({ newDynamicRoleId: data.dynamic_role_id || null })
    if (guardError) return { success: false, error: guardError }

    // Seat limit of the workspace plan (the DB trigger enforces it too).
    const seatClient = await import('@/lib/supabase/server').then(m => m.createClient()) as any
    const { data: subRows } = await seatClient.rpc('get_my_subscription')
    const sub = Array.isArray(subRows) ? subRows[0] : subRows
    if (sub && sub.seats_used >= sub.seat_limit) {
      return {
        success: false,
        code: 'SEAT_LIMIT' as const,
        error: `بلغت الحد الأقصى لباقتك (${sub.seat_limit} موظف). رقِّ الباقة أو أوقف حساب موظف غير نشط.`,
      }
    }

    // We MUST use the service role key to bypass RLS and create users
    // without logging out the current admin user.
    const adminAuthClient = (await getTenantAdmin()).admin as any

    // 1. Create the user in auth.users
    const { data: authData, error: authError } = await adminAuthClient.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: {
        full_name: data.fullName,
      },
    })

    if (authError) {
      console.error('createUser auth error:', authError)
      // handle_new_user() rejects the insert when the workspace is at its seat limit
      if (/database error/i.test(authError.message)) {
        return { success: false, code: 'SEAT_LIMIT' as const, error: 'تعذّر إنشاء الموظف. على الأرجح بلغت الحد الأقصى لعدد المستخدمين في باقتك.' }
      }
      return { success: false, error: authError.message }
    }

    const userId = authData.user.id

    // 2. Update the auto-generated profile with the full_name and dynamic_role_id
    const { error: profileError } = await adminAuthClient
      .from('profiles')
      .update({
        full_name: data.fullName,
        dynamic_role_id: data.dynamic_role_id || null,
        country_id: data.country_id || null,
        branch_id: data.branch_id || null,
        team_id: data.team_id || null
      })
      .eq('id', userId)

    if (profileError) {
      console.error('createUser profile error:', profileError)
      // Note: We might want to handle rollback if this fails, 
      // but for now we'll just return the error.
      return { success: false, error: 'حدث خطأ أثناء تحديث بيانات الملف الشخصي.' }
    }

    const { revalidatePath } = await import('next/cache')
    revalidatePath('/settings/team')

    return { success: true }
  } catch (error) {
    console.error('createUser unexpected error:', error)
    return { success: false, error: 'حدث خطأ غير متوقع.' }
  }
}

async function checkManageUsersPerm() {
  const supabase = await import('@/lib/supabase/server').then(m => m.createClient())
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'manage_users' })
  return !!hasPerm
}

export async function updateUserAdmin(
  userId: string,
  data: {
    fullName: string
    email: string
    password?: string
    role: AppRole
  }
) {
  try {
    const hasPerm = await checkManageUsersPerm()
    if (!hasPerm) {
      return { success: false, error: 'Unauthorized: Insufficient permissions to manage users.' }
    }

    // Changes the legacy role column (can set ADMIN) and email/password: privileged callers only
    const guardError = await checkUserAdminAction({ targetUserId: userId, changesLegacyRole: true })
    if (guardError) return { success: false, error: guardError }

    const adminAuthClient = (await getTenantAdmin()).admin as any

    // 1. Update auth.users (email, password if provided, and user_metadata)
    const authUpdateData: any = {
      email: data.email,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
    }
    
    if (data.password) {
      authUpdateData.password = data.password
    }

    const { error: authError } = await adminAuthClient.auth.admin.updateUserById(userId, authUpdateData)

    if (authError) {
      console.error('updateUserAdmin auth error:', authError)
      return { success: false, error: authError.message }
    }

    // 2. Update profiles table
    const { error: profileError } = await adminAuthClient
      .from('profiles')
      .update({
        full_name: data.fullName,
        role: data.role,
      })
      .eq('id', userId)

    if (profileError) {
      console.error('updateUserAdmin profile error:', profileError)
      return { success: false, error: 'حدث خطأ أثناء تحديث بيانات الملف الشخصي.' }
    }

    return { success: true }
  } catch (error) {
    console.error('updateUserAdmin unexpected error:', error)
    return { success: false, error: 'حدث خطأ غير متوقع.' }
  }
}
export async function deleteUser(userId: string) {
  try {
    const hasPerm = await checkManageUsersPerm()
    if (!hasPerm) {
      return { success: false, error: 'ليس لديك صلاحية لحذف الموظفين.' }
    }

    const guardError = await checkUserAdminAction({ targetUserId: userId })
    if (guardError) return { success: false, error: guardError }

    const adminAuthClient = (await getTenantAdmin()).admin as any
    
    // 1. Check for ACTIVE linked leads only
    const { count: activeLeadsCount } = await adminAuthClient
      .from('leads')
      .select('*', { count: 'exact', head: true })
      .eq('owner_id', userId)
      .is('deleted_at', null)

    if (activeLeadsCount && activeLeadsCount > 0) {
      return { 
        success: false, 
        error: `لا يمكن حذف الموظف: يوجد ${activeLeadsCount} عميل نشط مرتبط به. يرجى نقل عملائه أولاً أو إيقاف تفعيل حسابه بدلاً من حذفه.` 
      }
    }

    // 2. Check for uncompleted tasks
    const { count: tasksCount } = await adminAuthClient
      .from('lead_tasks')
      .select('*', { count: 'exact', head: true })
      .eq('owner_id', userId)
      .eq('is_completed', false)

    if (tasksCount && tasksCount > 0) {
      return { 
        success: false, 
        error: `لا يمكن حذف الموظف: يوجد ${tasksCount} مهام معلقة مرتبطة به. يرجى إكمال المهام أولاً أو نقلها.` 
      }
    }

    // 3. Handle soft-deleted leads (in Recycle Bin):
    // If this employee has leads that were previously soft-deleted, reassign their owner_id
    // to an active admin so they remain preserved in the Recycle Bin without blocking profile deletion.
    const supabase = await import('@/lib/supabase/server').then(m => m.createClient())
    const { data: { user: currentUser } } = await supabase.auth.getUser()

    let targetAdminId = currentUser?.id
    if (!targetAdminId) {
      const { data: adminUser } = await adminAuthClient
        .from('profiles')
        .select('id')
        .eq('role', 'ADMIN')
        .neq('id', userId)
        .limit(1)
        .maybeSingle()
      targetAdminId = adminUser?.id
    }

    if (targetAdminId) {
      await adminAuthClient
        .from('leads')
        .update({ owner_id: targetAdminId })
        .eq('owner_id', userId)
        .not('deleted_at', 'is', null)
    }

    // 4. Delete user from auth (cascades to profile, permissions, notifications, etc.)
    const { error } = await adminAuthClient.auth.admin.deleteUser(userId)
    if (error) {
      console.error('Error deleting user:', error)
      return { success: false, error: 'تعذر الحذف بسبب قيود في قاعدة البيانات. يُفضل إيقاف الحساب بدلاً من الحذف.' }
    }

    const { revalidatePath } = await import('next/cache')
    revalidatePath('/settings/team')

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || 'حدث خطأ غير متوقع' }
  }
}
