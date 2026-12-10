'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import type { AppRole } from '@/types/database'
import { checkUserAdminAction } from '@/lib/auth/userAdminGuards'
import { getTenantAdmin } from '@/lib/supabase/tenant'


// Make sure the user has permissions to edit users
async function checkManageUsersStatus() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  // Call the RLS helper
  const { data, error } = await supabase.rpc('has_permission', { req_permission: 'manage_users' })
  if (error || !data) {
      // Fallback
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
      if (profile && profile.role === 'ADMIN') return true
      return false
  }
  return data
}

export async function updateUserAssignment(
  userId: string, 
  dynamicRoleId: string | null, 
  countryId: string | null = null,
  branchId: string | null = null,
  teamId: string | null = null
) {
  const hasPerm = await checkManageUsersStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_users permission.' }

  const supabase = createClient() as any
  console.log(`[updateUserAssignment] called for user ${userId} with payload:`, { dynamicRoleId, countryId, branchId, teamId })

  const { error } = await supabase
    .from('profiles')
    .update({ 
      dynamic_role_id: dynamicRoleId,
      country_id: countryId,
      branch_id: branchId,
      team_id: teamId
    })
    .eq('id', userId)

  if (error) {
    console.error('[updateUserAssignment] Supabase Error:', error)
    return { success: false, error: `حدث خطأ أثناء تحديث الصلاحية والفريق: ${error.message || JSON.stringify(error)}` }
  }

  revalidatePath('/settings/team', 'page')
  return { success: true }
}

export async function toggleUserStatus(userId: string, isActive: boolean) {
  const hasPerm = await checkManageUsersStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_users permission.' }

  const supabase = createClient() as any
  const { error } = await supabase.from('profiles')
    .update({ is_active: isActive })
    .eq('id', userId)

  if (error) {
    console.error('[toggleUserStatus] Error:', error.message)
    if (/seat limit/i.test(error.message)) {
      return { success: false, error: 'بلغت الحد الأقصى لعدد المستخدمين في باقتك. رقِّ الباقة من صفحة الاشتراك أو أوقف مستخدماً آخر.' }
    }
    return { success: false, error: 'حدث خطأ أثناء تحديث حالة المستخدم.' }
  }

  revalidatePath('/settings/team', 'page')
  return { success: true }
}

// Update user scope assignment: country, branch, or team
export async function updateUserScopeAssignment(
  userId: string,
  scopeLevel: string,
  targetId: string // could be country_id, branch_id, or team_id
) {
  const hasPerm = await checkManageUsersStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_users permission.' }

  const supabase = createClient() as any
  let updatePayload: { country_id: string | null, branch_id: string | null, team_id: string | null } = {
    country_id: null,
    branch_id: null,
    team_id: null
  }

  if (scopeLevel === 'COUNTRY') {
    updatePayload.country_id = targetId || null
  } else if (scopeLevel === 'BRANCH') {
    updatePayload.branch_id = targetId || null
  } else {
    // TEAM or lower
    updatePayload.team_id = targetId || null
  }

  console.log(`[updateUserScopeAssignment] called for user ${userId} with scope ${scopeLevel} and target ${targetId}. Payload:`, updatePayload)

  const { error } = await supabase
    .from('profiles')
    .update(updatePayload)
    .eq('id', userId)

  if (error) {
    console.error('[updateUserScopeAssignment] Supabase Error:', error)
    return { success: false, error: `حدث خطأ أثناء تحديث تعيين المستخدم: ${error.message || JSON.stringify(error)}` }
  }

  revalidatePath('/settings/team', 'page')
  return { success: true, payload: updatePayload }
}

// Update user details (name, dynamic role, password, scope assignments)
export async function updateUserDetails(
  userId: string,
  data: {
    fullName: string
    dynamicRoleId?: string | null
    password?: string
    countryId?: string | null
    branchId?: string | null
    teamId?: string | null
  }
) {
  try {
    const hasPerm = await checkManageUsersStatus()
    if (!hasPerm) return { success: false, error: 'ليس لديك صلاحية لإدارة وتعديل المستخدمين.' }

    // Runs with the service-role key below, so block privilege escalation here
    const guardError = await checkUserAdminAction({ targetUserId: userId, newDynamicRoleId: data.dynamicRoleId })
    if (guardError) return { success: false, error: guardError }

    const adminClient = (await getTenantAdmin()).admin as any

    const cleanName = data.fullName.trim()
    const cleanPassword = data.password?.trim() || ''

    // 1. If password is provided, validate and update in auth.users
    if (cleanPassword) {
      if (cleanPassword.length < 6) {
        return { success: false, error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' }
      }

      const { error: authError } = await adminClient.auth.admin.updateUserById(userId, {
        password: cleanPassword,
        user_metadata: { full_name: cleanName },
      })

      if (authError) {
        console.error('[updateUserDetails] Auth error:', authError)
        return { success: false, error: `حدث خطأ أثناء تحديث كلمة المرور: ${authError.message}` }
      }
    } else {
      // Keep user_metadata updated with full name
      const { error: metaError } = await adminClient.auth.admin.updateUserById(userId, {
        user_metadata: { full_name: cleanName },
      })
      if (metaError) {
        console.error('[updateUserDetails] Metadata error:', metaError)
      }
    }

    // 2. Update profiles table
    const profileUpdate: any = {
      full_name: cleanName,
    }

    if (data.dynamicRoleId !== undefined) {
      profileUpdate.dynamic_role_id = data.dynamicRoleId || null
    }
    if (data.countryId !== undefined) {
      profileUpdate.country_id = data.countryId || null
    }
    if (data.branchId !== undefined) {
      profileUpdate.branch_id = data.branchId || null
    }
    if (data.teamId !== undefined) {
      profileUpdate.team_id = data.teamId || null
    }

    const { error: profileError } = await adminClient
      .from('profiles')
      .update(profileUpdate)
      .eq('id', userId)

    if (profileError) {
      console.error('[updateUserDetails] Profile error:', profileError)
      return { success: false, error: `حدث خطأ أثناء تحديث الملف الشخصي للمستخدم: ${profileError.message}` }
    }

    revalidatePath('/settings/team', 'page')
    return { success: true, passwordUpdated: Boolean(cleanPassword) }
  } catch (err: any) {
    console.error('[updateUserDetails] Unexpected error:', err)
    return { success: false, error: `حدث خطأ غير متوقع: ${err?.message || 'تعذر الاتصال بالخادم.'}` }
  }
}

// Update user basic info (name)
export async function updateUserInfo(
  userId: string,
  fullName: string
) {
  return updateUserDetails(userId, { fullName })
}

