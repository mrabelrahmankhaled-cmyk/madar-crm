import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import MassTransferClient from './MassTransferClient'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export const metadata = {
  title: 'نقل الملكية الشامل',
}

export default async function MassTransferPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    notFound()
  }

  // Fetch role
  const { data } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  const profile = data as any

  if (profile?.role !== 'ADMIN' && profile?.role !== 'DATA_MANAGER') {
    notFound() // Only admins and data managers can access this
  }

  // Fetch all profiles to populate the dropdowns
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name, is_active')
    .order('full_name', { ascending: true })

  // Fetch leads count per owner to show how many leads each has
  // We use parallel count queries to bypass the 1000-row limit of .select()
  // and we use a properly configured admin client just in case RLS is tight.
  const adminSupabase = (await getTenantAdmin()).admin as any

  const leadsCountByOwner: Record<string, number> = {}
  
  if (profiles && profiles.length > 0) {
    await Promise.all(
      profiles.map(async (p: any) => {
        const { count } = await adminSupabase
          .from('leads')
          .select('*', { count: 'exact', head: true })
          .eq('owner_id', p.id)
          .is('deleted_at', null)
        
        if (count && count > 0) {
          leadsCountByOwner[p.id] = count
        }
      })
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-ink">نقل الملكية الشامل</h1>
        <p className="mt-2 text-sm text-muted">
          استخدم هذه الأداة لنقل كافة العملاء من موظف إلى آخر دفعة واحدة. هذه الميزة مفيدة جداً عند إيقاف حساب موظف أو مغادرته للعمل.
        </p>
      </div>

      <MassTransferClient 
        profiles={profiles || []} 
        leadsCountByOwner={leadsCountByOwner} 
        userRole={profile?.role}
        currentUserId={user.id}
      />
    </div>
  )
}
