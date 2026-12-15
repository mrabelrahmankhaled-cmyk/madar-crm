'use server'

import { createClient } from '@/lib/supabase/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { getTenantAdmin, getTenantContext } from '@/lib/supabase/tenant'

export async function updatePersonalSettings(data: { fullName: string; password?: string }) {
  const supabase = createClient()
  const { data: { user }, error: userError } = await supabase.auth.getUser()

  if (userError || !user) {
    return { success: false, error: 'Unauthorized' }
  }

  // Update password if provided
  if (data.password) {
    const { error: authError } = await supabase.auth.updateUser({
      password: data.password,
    })

    if (authError) {
      return { success: false, error: authError.message }
    }
  }

  // Update auth.users user_metadata
  const { error: metadataError } = await supabase.auth.updateUser({
    data: { full_name: data.fullName }
  })

  if (metadataError) {
    return { success: false, error: metadataError.message }
  }

  // Update profile full_name safely bypassing RLS using Service Role Key
  const adminClient = (await getTenantAdmin()).admin as any

  const { error: profileError } = await adminClient
    .from('profiles')
    .update({ full_name: data.fullName })
    .eq('id', user.id)

  if (profileError) {
    console.error('[updatePersonalSettings] profileError:', profileError)
    return { success: false, error: 'Failed to update profile name.' }
  }

  // The name shows in the top bar. Re-rendering this page also re-renders its
  // layout (so the new name appears at once); other pages are rendered fresh
  // on every visit, so there is nothing else to invalidate.
  revalidatePath('/settings/personal')
  return { success: true }
}

export async function toggleHideRejectedLeads(newValue: boolean) {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Not authenticated' }
  }

  const { error } = await (supabase as any)
    .from('system_settings')
    .update({ value: newValue })
    .eq('key', 'hide_rejected_leads')

  // Fallback: if row doesn't exist, insert it
  if (error) {
    const { error: upsertError } = await (supabase as any)
      .from('system_settings')
      .upsert(
        { tenant_id: (await getTenantContext()).tenantId, key: 'hide_rejected_leads', value: newValue },
        { onConflict: 'tenant_id,key' }
      )

    if (upsertError) {
      console.error('Error toggling hide_rejected_leads:', upsertError)
      return { error: upsertError.message }
    }
  }

  revalidatePath('/leads')
  return { success: true }
}
