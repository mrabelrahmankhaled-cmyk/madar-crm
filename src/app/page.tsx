import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import type { AppRole } from '@/types/database'

export default async function Home() {
  const supabase = createClient()

  // Check if a user session exists
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Fetch the user's role from the profiles table
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/locked')

  const userProfile = profile as unknown as { role: string } | null
  const role = (userProfile?.role as AppRole) ?? 'SALES_REP'

  const { data: hasViewReports } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_reports' })
  const canViewReports = hasViewReports || role === 'ADMIN'

  // Redirect based on permission
  if (canViewReports) {
    redirect('/reports')
  } else {
    redirect('/leads')
  }
}
