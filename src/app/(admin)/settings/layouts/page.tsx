import { createClient } from '@/lib/supabase/server'
import LayoutBuilderClient from './LayoutBuilderClient'
import { redirect } from 'next/navigation'

export const metadata = {
  title: 'Layout Builder',
}

export default async function LayoutsPage() {
  const supabase = createClient()
  const { data: userData } = await supabase.auth.getUser()

  if (!userData.user) {
    redirect('/login')
  }

  // Get current user role
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single()

  const userProfile = profile as unknown as { role: string } | null
  const role = userProfile?.role

  if (role !== 'ADMIN') {
    redirect('/reports')
  }

  // Fetch all active system fields
  const { data: fields } = await supabase
    .from('system_fields')
    .select('*')
    .eq('is_active', true)
    .order('display_order', { ascending: true })

  return (
    <div className="flex h-full flex-col">
      <LayoutBuilderClient initialFields={fields || []} />
    </div>
  )
}
