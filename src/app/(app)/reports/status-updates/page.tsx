import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import StatusUpdatesClient from './StatusUpdatesClient'

export const metadata = {
  title: 'تحديثات حالات العملاء اليوم',
  description: 'جميع تغييرات حالات العملاء خلال اليوم الحالي',
}

export default async function StatusUpdatesPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Build today's range
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayISO = today.toISOString()

  // Fetch all UPDATE audit logs for today (RLS filters per role)
  const { data: logs } = await (supabase as any)
    .from('audit_logs')
    .select('id, entity_id, details, created_at, user_id')
    .eq('action', 'UPDATE')
    .eq('entity', 'LEAD')
    .gte('created_at', todayISO)
    .order('created_at', { ascending: false })

  if (!logs || logs.length === 0) {
    return <StatusUpdatesClient updates={[]} />
  }

  // Filter only records where lead_status actually changed
  const statusChangeLogs = (logs as any[]).filter((log: any) => {
    const oldStatus = log.details?.old?.lead_status
    const newStatus = log.details?.new?.lead_status
    return oldStatus !== newStatus
  })

  // Get unique user IDs to fetch names
  const userIds = Array.from(new Set(statusChangeLogs.map((l: any) => l.user_id).filter(Boolean))) as string[]
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name')
    .in('id', userIds)

  const profileMap = Object.fromEntries(((profiles as any[]) || []).map((p: any) => [p.id, p.full_name]))

  // Build the updates array
  const updates = statusChangeLogs.map((log: any) => ({
    id: log.id,
    lead_id: log.entity_id || null,
    lead_name: log.details?.new?.lead_name || log.details?.old?.lead_name || 'عميل غير معروف',
    old_status: log.details?.old?.lead_status || null,
    new_status: log.details?.new?.lead_status || null,
    changed_by_name: log.user_id ? (profileMap[log.user_id] || null) : null,
    changed_at: log.created_at,
  }))

  return <StatusUpdatesClient updates={updates} />
}
