import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import InboxClient from './InboxClient'

/**
 * Server Component — /whatsapp-inbox
 *
 * 1. Auth guard
 * 2. Initial chats fetch (SSR for instant paint)
 * 3. Passes user context + initial data to InboxClient
 */
export default async function WhatsAppInboxPage() {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // Resolve the CRM user profile for role check + sent_by_user_id
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role')
    .eq('id', user.id)
    .single<{ full_name: string; role: string }>()

  if (!profile) redirect('/login')

  // Fetch chats joined with their phone_account details
  // We fetch the 50 most recent chats as the initial state.
  const { data: chats } = await (supabase as any)
    .from('chats')
    .select(`
      id,
      customer_phone,
      contact_name,
      last_message_at,
      last_message_preview,
      unread_count,
      is_archived,
      phone_accounts (
        id,
        phone_number,
        display_name
      )
    `)
    .eq('is_archived', false)
    .order('last_message_at', { ascending: false })
    .limit(50)

  return (
    <InboxClient
      userId={user.id}
      userRole={profile.role}
      initialChats={chats ?? []}
    />
  )
}
