import { createClient } from '@/lib/supabase/server'
import ImportHistoryClient, { ImportHistoryRow } from './ImportHistoryClient'
import { ClipboardList } from 'lucide-react'

export const metadata = {
  title: 'سجل الاستيراد',
  description: 'مراجعة وتتبع جميع عمليات الاستيراد والتراجع عنها.',
}

export default async function ImportHistoryPage() {
  const supabase = createClient()

  // Fetch recent import logs
  const { data: auditLogs } = await supabase
    .from('audit_logs')
    .select('id, created_at, details, profiles!user_id(full_name)')
    .eq('action', 'IMPORT')
    .eq('entity', 'LEAD')
    .order('created_at', { ascending: false })
    .limit(100)

  const history: ImportHistoryRow[] = (auditLogs || []).map((log: any) => ({
    id: log.id,
    created_at: log.created_at,
    details: log.details,
    user: log.profiles,
  }))

  return (
    <div className="mx-auto max-w-7xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
          <ClipboardList size={24} className="text-primary-ink" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-ink">سجل الاستيراد</h1>
          <p className="text-sm text-muted">تابع جميع عمليات الاستيراد وتراجع عنها عند الحاجة.</p>
        </div>
      </header>

      {/* ── History Table ─────────────────────────────────────────────────── */}
      <ImportHistoryClient history={history} />
    </div>
  )
}
