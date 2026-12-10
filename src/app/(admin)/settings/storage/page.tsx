import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import StorageClient from './StorageClient'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export const metadata = {
  title: 'التخزين والاستهلاك',
  description: 'لوحة متابعة استهلاك قاعدة البيانات والموارد.',
}

export default async function StoragePage() {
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
        <p className="text-red-700 font-bold">عذراً، هذه الصفحة متاحة فقط لمدراء النظام.</p>
      </div>
    )
  }

  // Use Service Role to bypass RLS and count all records accurately
  const adminClient = (await getTenantAdmin()).admin as any

  // Fetch Exact Counts in Parallel
  const [leadsRes, usersRes, logsRes] = await Promise.all([
    adminClient.from('leads').select('*', { count: 'exact', head: true }),
    adminClient.from('profiles').select('*', { count: 'exact', head: true }),
    adminClient.from('audit_logs').select('*', { count: 'exact', head: true }),
  ])

  return (
    <StorageClient
      leadsCount={leadsRes.count || 0}
      usersCount={usersRes.count || 0}
      logsCount={logsRes.count || 0}
    />
  )
}
