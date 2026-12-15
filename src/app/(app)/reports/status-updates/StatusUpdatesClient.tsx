'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeftRight, ChevronRight, Clock, User2, TrendingUp, Search } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ar } from 'date-fns/locale'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface StatusUpdate {
  id: string
  lead_name: string
  lead_id: string | null
  old_status: string | null
  new_status: string | null
  changed_by_name: string | null
  changed_at: string
}

interface StatusUpdatesClientProps {
  updates: StatusUpdate[]
}

// ─────────────────────────────────────────────────────────────────────────────
// Status Badge
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
  'عميل محتمل':  'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  'تم التواصل': 'bg-indigo-500/15 text-indigo-700 ring-indigo-500/25',
  'مهتم':        'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  'غير مهتم':    'bg-red-500/15 text-red-700 ring-red-500/25',
  'عميل فعلي':   'bg-primary/15 text-primary-ink ring-primary/25',
}

function StatusChip({ status }: { status: string | null }) {
  if (!status) return <span className="text-zinc-500 text-xs">—</span>
  const cls = STATUS_COLORS[status] || 'bg-zinc-500/15 text-zinc-700 ring-zinc-500/25'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${cls}`}>
      {status}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function StatusUpdatesClient({ updates }: StatusUpdatesClientProps) {
  const [search, setSearch] = useState('')

  const filtered = updates.filter(u =>
    !search ||
    u.lead_name.toLowerCase().includes(search.toLowerCase()) ||
    (u.changed_by_name || '').toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="min-h-screen bg-canvas">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-8 sm:px-6">

        {/* ── Header ── */}
        <header className="mb-8" dir="rtl">
          <nav className="mb-2 flex items-center gap-1.5 text-xs text-zinc-500">
            <Link prefetch={false} href="/reports" className="hover:text-ink transition">التقارير</Link>
            <ChevronRight size={12} className="rotate-180" />
            <span className="text-zinc-700">تحديثات حالات العملاء اليوم</span>
          </nav>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 ring-1 ring-indigo-500/20">
                <TrendingUp size={20} className="text-indigo-700" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-ink">تحديثات الحالات اليوم</h1>
                <p className="text-xs sm:text-sm text-muted">
                  {new Date().toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                  {' — '}
                  <span className="text-ink font-semibold">{updates.length}</span> تحديث
                </p>
              </div>
            </div>

            {/* Search */}
            <div className="relative w-full sm:w-64 shrink-0">
              <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="بحث..."
                className="w-full rounded-xl border border-line bg-zinc-50 py-2 pr-9 pl-4 text-sm text-ink placeholder:text-zinc-500 outline-none focus:border-primary"
              />
            </div>
          </div>
        </header>

        {/* ── List ── */}
        <div className="rounded-2xl border border-line bg-surface overflow-hidden" dir="rtl">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-100">
                <ArrowLeftRight size={28} className="text-zinc-500" />
              </div>
              <p className="font-semibold text-ink">
                {search ? 'لا توجد نتائج' : 'لا توجد تحديثات اليوم'}
              </p>
              <p className="text-sm text-zinc-500">
                {search ? 'جرب بحثاً مختلفاً' : 'لم يتم تغيير حالة أي عميل حتى الآن'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto hide-scrollbar w-full">
              <div className="min-w-[700px]">
                {/* Table header */}
                <div className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-4 border-b border-line px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  <span>اسم العميل</span>
                  <span className="w-28 sm:w-32 text-center">من</span>
                  <span className="w-8 text-center">←</span>
                  <span className="w-28 sm:w-32 text-center">إلى</span>
                  <span className="w-36 text-left">الموظف / الوقت</span>
                </div>

                <div className="divide-y divide-line">
                  {filtered.map(update => (
                    <div key={update.id} className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-4 px-5 py-4 transition hover:bg-zinc-50">
                      <div>
                        {update.lead_id ? (
                          <Link prefetch={false}
                            href={`/leads/${update.lead_id}`}
                            className="font-semibold text-ink hover:text-primary-ink transition"
                          >
                            {update.lead_name}
                          </Link>
                        ) : (
                          <span className="font-semibold text-ink">{update.lead_name}</span>
                        )}
                      </div>

                      <div className="w-28 sm:w-32 text-center">
                        <StatusChip status={update.old_status} />
                      </div>

                      <div className="w-8 text-center">
                        <ArrowLeftRight size={14} className="mx-auto text-zinc-500" />
                      </div>

                      <div className="w-28 sm:w-32 text-center">
                        <StatusChip status={update.new_status} />
                      </div>

                      <div className="w-36 text-left">
                        <div className="flex items-center gap-1 text-xs text-muted">
                          <User2 size={11} />
                          <span>{update.changed_by_name || '—'}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-zinc-500">
                          <Clock size={11} />
                          <span>{formatDistanceToNow(new Date(update.changed_at), { addSuffix: true, locale: ar })}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {filtered.length > 0 && (
          <p className="mt-3 text-center text-xs text-zinc-500" dir="rtl">
            عرض {filtered.length} من {updates.length} تحديث
          </p>
        )}
      </div>
    </div>
  )
}
