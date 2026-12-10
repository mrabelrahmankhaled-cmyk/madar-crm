import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import RecycleBinClient from './RecycleBinClient'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export const metadata = {
  title: 'سلة المحذوفات',
  description: 'إدارة واستعادة السجلات المحذوفة.',
}

export default async function RecycleBinPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Get user role
  const { data: profile } = await (supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single() as any)

  if (profile?.role !== 'ADMIN') {
    return (
      <div className="flex h-64 items-center justify-center p-6 text-center">
        <p className="text-red-700 font-bold">عذراً، سلة المحذوفات متاحة فقط لمدراء النظام.</p>
      </div>
    )
  }

  // Use Service Role to fetch deleted leads (bypassing RLS which hides deleted rows)
  const adminClient = (await getTenantAdmin()).admin as any

  const { data: deletedLeads } = await adminClient
    .from('leads')
    .select(`
      id,
      lead_name,
      unified_phone,
      deleted_at,
      owner_id,
      profiles:owner_id (full_name)
    `)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(500)

  return <RecycleBinClient initialLeads={deletedLeads || []} />
}
