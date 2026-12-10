import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import HierarchyClient from './HierarchyClient'

export const metadata = {
  title: 'إدارة الهيكل التنظيمي',
}

export default async function HierarchyPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Check permission
  const { data: hasPerm } = await supabase.rpc('has_permission', { req_permission: 'manage_hierarchy' })
  if (!hasPerm) {
    // Fallback for legacy admin
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (!profile || profile.role !== 'ADMIN') {
      redirect('/')
    }
  }

  // Fetch full hierarchy
  const { data: companies } = await supabase.from('companies').select('*').order('created_at', { ascending: true })
  const { data: countries } = await supabase.from('countries').select('*').order('created_at', { ascending: true })
  const { data: branches } = await supabase.from('branches').select('*').order('created_at', { ascending: true })
  const { data: teams } = await supabase.from('teams').select('*').order('created_at', { ascending: true })

  return (
    <HierarchyClient 
      initialCompanies={companies || []}
      initialCountries={countries || []}
      initialBranches={branches || []}
      initialTeams={teams || []}
    />
  )
}
