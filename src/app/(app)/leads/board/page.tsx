import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getCachedSystemFields } from '@/lib/services/systemFields'
import KanbanBoardClient from './KanbanBoardClient'
import type { Lead, AppRole, SystemField } from '@/types/database'

export const metadata = {
  title: 'لوحة مسار المبيعات',
  description: 'إدارة وتتبع عملائك المحتملين.',
}

export type LeadWithOwner = Lead & {
  owner: { full_name: string } | null
}

export default async function LeadsBoardPage() {
  const supabase = createClient()

  // ── Resolve current user role ──────────────────────────────────────────────
  const { data: { user } } = await supabase.auth.getUser()
  const { data: profile } = user
    ? await supabase
        .from('profiles')
        .select('full_name, role')
        .eq('id', user.id)
        .single<{ full_name: string; role: AppRole }>()
    : { data: null }

  // ── Fetch leads (RLS auto-filters by role) ─────────────────────────────────
  const PAGE_SIZE = 1000

  // Only fetch the first chunk on the server for instant page load
  // The client component will progressively load the rest in the background
  const { data: chunk, error } = await supabase
    .from('leads')
    .select(`
      id,
      lead_name,
      unified_phone,
      lead_status,
      lead_source,
      last_contact_date,
      custom_data,
      owner_id,
      created_at,
      updated_at,
      owner:profiles!owner_id ( full_name )
    `)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .range(0, PAGE_SIZE - 1)

  const rawLeads: LeadWithOwner[] = (chunk as LeadWithOwner[]) || []
  const leadsError = error as { message: string } | null

  // Get total count so the client knows how many to fetch
  const { count } = await supabase
    .from('leads')
    .select('id', { count: 'exact', head: true })
    .is('deleted_at', null)
    
  const totalLeads = count || 0

  if (leadsError) {
    console.error('[LeadsBoardPage] fetch error:', leadsError.message)
  }

  // ── Fetch active system_fields (cached for 1 hour) to get status options ───
  const allFields = await getCachedSystemFields('LEADS')
  const statusField = allFields.find(f => f.field_name === 'lead_status')

  let statusOptions: string[] = []
  if (statusField?.options && Array.isArray(statusField.options)) {
    statusOptions = statusField.options as string[]
  }

  return (
    <Suspense fallback={<PageSkeleton />}>
      <KanbanBoardClient
        initialLeads={rawLeads}
        totalLeads={totalLeads}
        statusOptions={statusOptions}
      />
    </Suspense>
  )
}

function PageSkeleton() {
  return (
    <div className="min-h-screen bg-canvas p-8 animate-pulse">
      <div className="mx-auto flex h-full gap-4 overflow-x-hidden">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-full min-w-[300px] rounded-2xl bg-zinc-50" />
        ))}
      </div>
    </div>
  )
}
