import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AuditLogClient from './AuditLogClient'
import { fetchAuditLogs } from '@/app/actions/audit'

export const metadata = {
  title: 'سجل تدقيق النظام',
}

export default async function AuditPage({ searchParams }: { searchParams: { [key: string]: string | string[] | undefined } }) {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Check view_audit_logs permission
  const { data: hasPerm } = await supabase.rpc('has_permission', { req_permission: 'view_audit_logs' })
  if (!hasPerm) {
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (!profile || profile.role !== 'ADMIN') {
      redirect('/')
    }
  }

  const tableName = typeof searchParams.table === 'string' ? searchParams.table : undefined
  const action = typeof searchParams.action === 'string' ? searchParams.action : undefined
  const userName = typeof searchParams.user === 'string' ? searchParams.user : undefined
  const date = typeof searchParams.date === 'string' ? searchParams.date : undefined
  
  const page = typeof searchParams.page === 'string' ? parseInt(searchParams.page, 10) : 1
  const limit = 50
  const offset = (page - 1) * limit

  const { data, count, success, error } = await fetchAuditLogs({
    tableName,
    action,
    userName,
    date,
    limit,
    offset
  })

  // Fetch active users for the combobox and other references for mappings
  const [
    { data: profiles },
    { data: allProfiles },
    { data: teams },
    { data: branches },
    { data: roles },
    { data: companies },
    { data: countries }
  ] = await Promise.all([
    supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name', { ascending: true }),
    supabase.from('profiles').select('id, full_name'),
    supabase.from('teams').select('id, name'),
    supabase.from('branches').select('id, name'),
    supabase.from('roles').select('id, name'),
    supabase.from('companies').select('id, name'),
    supabase.from('countries').select('id, name')
  ])

  const mappings: Record<string, string> = {}
  
  if (teams) teams.forEach((t: any) => { mappings[t.id] = t.name })
  if (branches) branches.forEach((b: any) => { mappings[b.id] = b.name })
  if (roles) roles.forEach((r: any) => { mappings[r.id] = r.name })
  if (companies) companies.forEach((c: any) => { mappings[c.id] = c.name })
  if (countries) countries.forEach((c: any) => { mappings[c.id] = c.name })
  if (allProfiles) allProfiles.forEach((p: any) => { mappings[p.id] = p.full_name })

  if (!success) {
    // Should gracefully handle error, but for now we'll pass an empty array
    console.error(error)
  }

  return (
    <AuditLogClient 
      initialLogs={data || []}
      totalCount={count || 0}
      currentPage={page}
      limit={limit}
      initialFilters={{ tableName, action, userName, date }}
      profiles={profiles || []}
      mappings={mappings}
    />
  )
}
