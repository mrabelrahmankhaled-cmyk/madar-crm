'use server'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export async function logWhatsAppInteraction(leadId: string, leadName: string) {
  try {
    const adminClient = (await getTenantAdmin()).admin as any

    // Get the current user via regular client
    const { createClient } = require('@/lib/supabase/server')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { success: false, error: 'Unauthorized' }

    // Insert directly into audit_logs
    const { error } = await adminClient.from('audit_logs').insert({
      entity_id: leadId,
      action: 'UPDATE',
      entity: 'LEAD',
      details: { message: `قام ببدء محادثة واتساب مع العميل ${leadName}` },
      user_id: user.id
    })

    if (error) {
      console.error('[logWhatsAppInteraction] insert error', error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (error: any) {
    console.error('[logWhatsAppInteraction]', error)
    return { success: false, error: error.message || 'Failed to log interaction' }
  }
}

export async function logPhoneCallInteraction(leadId: string, leadName: string) {
  try {
    const adminClient = (await getTenantAdmin()).admin as any

    // Get the current user via regular client
    const { createClient } = require('@/lib/supabase/server')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { success: false, error: 'Unauthorized' }

    // Insert directly into audit_logs
    const { error } = await adminClient.from('audit_logs').insert({
      entity_id: leadId,
      action: 'PHONE_CALL',
      entity: 'leads',
      details: { message: `قام بالاتصال هاتفياً بالعميل ${leadName}` },
      user_id: user.id
    })

    if (error) {
      console.error('[logPhoneCallInteraction] insert error', error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (error: any) {
    console.error('[logPhoneCallInteraction]', error)
    return { success: false, error: error.message || 'Failed to log interaction' }
  }
}
