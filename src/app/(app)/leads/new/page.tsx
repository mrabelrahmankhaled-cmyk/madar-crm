import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import CreateLeadClient from './CreateLeadClient'
import type { SystemField, AppRole } from '@/types/database'
import { redirect } from 'next/navigation'

export const metadata = {
  title: 'إضافة عميل جديد',
  description: 'إضافة عميل جديد للنظام.',
}

export default async function NewLeadPage() {
  const supabase = createClient()

  // Auth check
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    redirect('/auth/login')
  }

  // Get user profile (for role and defaults)
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role, roles(scope_level)')
    .eq('id', user.id)
    .single<any>()

  if (!profile || profile.role === 'SALES_REP' || profile.role === 'DATA_MANAGER') {
    // Only admins or supervisors can see ALL profiles in the dropdown?
    // Actually, CreateLeadClient handles the dropdown depending on the role.
  }

  // Fetch profiles for the owner dropdown — only active users
  const { data: rawProfiles } = await supabase
    .from('profiles')
    .select('id, full_name')
    .eq('is_active', true)
    .order('full_name', { ascending: true })
    .limit(200)


  // Fetch system_fields for Leads
  const { data: rawFields } = await supabase
    .from('system_fields')
    .select('*')
    .eq('module', 'LEADS')
    .eq('is_active', true)
    // Order by section_name then display_order for predictable mapping
    .order('section_name', { ascending: true })
    .order('display_order', { ascending: true })

  // Fetch canTransfer permission
  const { data: canTransfer } = await (supabase.rpc as any)('has_permission', { req_permission: 'transfer_leads' })

  return (
    <Suspense fallback={<PageSkeleton />}>
      <CreateLeadClient
        systemFields={(rawFields ?? []) as SystemField[]}
        profiles={rawProfiles ?? []}
        userRole={profile?.role ?? 'SALES_REP'}
        currentUser={{
          id: user.id,
          full_name: profile?.full_name || '',
          role: profile?.role || 'SALES_REP',
          data_scope_level: profile?.roles?.scope_level || (profile?.role === 'BRANCH_MANAGER' ? 'BRANCH' : (profile?.role === 'SALES_REP' ? 'OWN' : 'ALL'))
        }}
        canTransfer={!!canTransfer}
      />
    </Suspense>
  )
}

function PageSkeleton() {
  return (
    <div className="min-h-screen bg-canvas p-8 animate-pulse" dir="rtl">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="h-8 w-56 rounded-lg bg-zinc-50" />
        <div className="grid grid-cols-2 gap-4">
          <div className="h-12 rounded-lg bg-zinc-50" />
          <div className="h-12 rounded-lg bg-zinc-50" />
          <div className="h-12 rounded-lg bg-zinc-50" />
          <div className="h-12 rounded-lg bg-zinc-50" />
        </div>
      </div>
    </div>
  )
}
