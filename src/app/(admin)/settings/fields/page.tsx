import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import FieldsPageClient from './FieldsPageClient'
import type { SystemField } from '@/types/database'

export const metadata = {
  title: 'منشئ الحقول',
  description: 'إنشاء وإدارة الحقول الديناميكية المخصصة.',
}

/**
 * Server Component — fetches all system_fields rows and passes them
 * to the Client Component for interactive rendering.
 */
export default async function FieldsSettingsPage() {
  const supabase = createClient()

  const { data: fields, error } = await supabase
    .from('system_fields')
    .select('*')
    .order('module', { ascending: true })
    .order('section_name', { ascending: true })
    .order('display_order', { ascending: true })

  if (error) {
    // Rendering an error boundary-compatible throw would be better in production
    console.error('[FieldsSettingsPage] fetch error:', error)
  }

  return (
    <Suspense fallback={<PageSkeleton />}>
      <FieldsPageClient initialFields={(fields ?? []) as SystemField[]} />
    </Suspense>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Loading skeleton (shown while Suspense resolves)
// ─────────────────────────────────────────────────────────────────────────────
function PageSkeleton() {
  return (
    <div className="min-h-screen bg-surface p-8">
      <div className="mx-auto max-w-6xl animate-pulse space-y-4">
        <div className="h-8 w-48 rounded-lg bg-zinc-50" />
        <div className="h-4 w-72 rounded-lg bg-zinc-50" />
        <div className="mt-8 h-12 rounded-xl bg-zinc-50" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-zinc-50" />
        ))}
      </div>
    </div>
  )
}
