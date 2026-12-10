import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import CallsPageClient from './CallsPageClient'

export const metadata = {
  title: 'مكالمات الفريق اليوم',
  description: 'سجل مكالمات الفريق خلال اليوم',
}

export default async function CallsPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Get current user profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', user.id)
    .single()

  // Build today's date range
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayISO = today.toISOString()

  // Fetch today's calls (RLS filters automatically)
  const { data: calls } = await (supabase as any)
    .from('call_logs')
    .select(`
      id,
      lead_id,
      lead_name,
      call_result,
      notes,
      called_at,
      caller:called_by (full_name)
    `)
    .gte('called_at', todayISO)
    .order('called_at', { ascending: false })

  return (
    <CallsPageClient
      initialCalls={(calls as any) || []}
      currentUserName={(profile as any)?.full_name || 'موظف'}
    />
  )
}
