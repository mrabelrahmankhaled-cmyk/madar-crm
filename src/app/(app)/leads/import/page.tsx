import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ImportWizardClient from './ImportWizardClient'
import type { SystemField, AppRole } from '@/types/database'

export const metadata = {
  title: 'استيراد العملاء',
  description: 'استيراد جماعي للعملاء عبر ملف CSV.',
}

export default async function ImportLeadsPage() {
  const supabase = createClient()

  // ── Auth + role guard ──────────────────────────────────────────────────────
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single<{ role: AppRole }>()

  // Check RBAC permission for import_excel
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'import_excel' })

  // Only users with import_excel permission or ADMIN may bulk import
  if (!hasPerm && (!profile || profile.role !== 'ADMIN')) {
    redirect('/leads')
  }

  // ── Fetch active LEADS system_fields for the column mapper ────────────────
  const { data: rawFields } = await supabase
    .from('system_fields')
    .select('*')
    .eq('module', 'LEADS')
    .eq('is_active', true)
    .order('section_name', { ascending: true })
    .order('display_order', { ascending: true })

  return (
    <ImportWizardClient systemFields={(rawFields ?? []) as SystemField[]} />
  )
}
