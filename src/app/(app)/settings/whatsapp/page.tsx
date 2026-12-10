import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import WhatsAppNumbersClient from './WhatsAppNumbersClient'

/**
 * Server Component — /settings/whatsapp
 *
 * Responsibilities:
 *  1. Auth guard (redirects to /login if unauthenticated)
 *  2. Initial data fetch of phone_accounts from Supabase
 *  3. Passes data to the Client Component for interactivity
 */
export default async function WhatsAppNumbersPage() {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // Fetch all non-deleted phone accounts, ordered by creation date
  const { data: phoneAccounts, error } = await (supabase as any)
    .from('phone_accounts')
    .select('id, phone_number, display_name, department, status, last_synced_at, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[WhatsAppNumbersPage] Error fetching phone_accounts:', error.message)
  }

  return <WhatsAppNumbersClient initialAccounts={phoneAccounts ?? []} />
}
