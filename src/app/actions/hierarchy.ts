'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

// Make sure the user has permissions to edit hierarchy
async function checkManageHierarchyStatus() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  // Call the RLS helper we built in SQL
  const { data, error } = await supabase.rpc('has_permission', { req_permission: 'manage_hierarchy' })
  if (error || !data) {
      // Fallback: If rpc fails or user doesn't have permission, check if they are ADMIN natively
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
      if (profile && profile.role === 'ADMIN') return true
      return false
  }
  return data
}

// ---------------------------------------------------------------------------
//  Companies
// ---------------------------------------------------------------------------

export async function createCompany(name: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized: Missing manage_hierarchy permission.' }

  const supabase = createClient() as any
  const { data, error } = await supabase.from('companies').insert({ name }).select().single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}

// ---------------------------------------------------------------------------
//  Countries
// ---------------------------------------------------------------------------

export async function createCountry(company_id: string, name: string, code: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase.from('countries').insert({ company_id, name, code }).select().single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}

export async function deleteCountry(id: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { error } = await supabase.from('countries').delete().eq('id', id)

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true }
}

export async function updateCountry(id: string, name: string, code: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase
    .from('countries')
    .update({ name, code })
    .eq('id', id)
    .select()
    .single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}


// ---------------------------------------------------------------------------
//  Branches
// ---------------------------------------------------------------------------

export async function createBranch(country_id: string, name: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase.from('branches').insert({ country_id, name }).select().single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}

export async function deleteBranch(id: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { error } = await supabase.from('branches').delete().eq('id', id)

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true }
}

export async function updateBranch(id: string, name: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase
    .from('branches')
    .update({ name })
    .eq('id', id)
    .select()
    .single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}


// ---------------------------------------------------------------------------
//  Teams
// ---------------------------------------------------------------------------

export async function createTeam(branch_id: string, name: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase.from('teams').insert({ branch_id, name }).select().single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}

export async function deleteTeam(id: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { error } = await supabase.from('teams').delete().eq('id', id)

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true }
}

export async function updateTeam(id: string, name: string) {
  const hasPerm = await checkManageHierarchyStatus()
  if (!hasPerm) return { success: false, error: 'Unauthorized.' }

  const supabase = createClient() as any
  const { data, error } = await supabase
    .from('teams')
    .update({ name })
    .eq('id', id)
    .select()
    .single()

  if (error) return { success: false, error: error.message }
  revalidatePath('/settings/hierarchy')
  return { success: true, data }
}

