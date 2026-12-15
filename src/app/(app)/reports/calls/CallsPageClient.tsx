'use client'

import { containsPattern } from '@/lib/search/leadSearch'
import { useState, useTransition, useEffect } from 'react'
import Link from 'next/link'
import { Phone, ChevronRight, CheckCircle2, XCircle, PhoneOff, Plus, X, Search, Clock, User2, MessageSquare, Loader2 } from 'lucide-react'
import { logCall, type CallResult } from '@/app/actions/calls'
import { createClient } from '@/lib/supabase/client'
import { formatDistanceToNow } from 'date-fns'
import { ar } from 'date-fns/locale'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface CallLog {
  id: string
  lead_id: string | null
  lead_name: string
  call_result: CallResult
  notes: string | null
  called_at: string
  caller: { full_name: string } | null
}

interface LeadOption {
  id: string
  lead_name: string
  unified_phone: string
}

interface CallsPageClientProps {
  initialCalls: CallLog[]
  currentUserName: string
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const RESULT_CONFIG: Record<CallResult, { label: string; icon: React.ReactNode; color: string; bg: string; ring: string }> = {
  ANSWERED:  { label: 'متصل', icon: <CheckCircle2 size={15} />, color: 'text-emerald-700', bg: 'bg-emerald-500/10', ring: 'ring-emerald-500/20' },
  NO_ANSWER: { label: 'لم يرد', icon: <XCircle size={15} />,      color: 'text-red-700',    bg: 'bg-red-500/10',    ring: 'ring-red-500/20'    },
  BUSY:      { label: 'مشغول', icon: <PhoneOff size={15} />,     color: 'text-amber-700',   bg: 'bg-amber-500/10',   ring: 'ring-amber-500/20'   },
}

// ─────────────────────────────────────────────────────────────────────────────
// Result Badge
// ─────────────────────────────────────────────────────────────────────────────
function ResultBadge({ result }: { result: CallResult }) {
  const cfg = RESULT_CONFIG[result]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ${cfg.color} ${cfg.bg} ${cfg.ring}`}>
      {cfg.icon}
      {cfg.label}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────
export default function CallsPageClient({ initialCalls, currentUserName }: CallsPageClientProps) {
  const [calls, setCalls] = useState<CallLog[]>(initialCalls)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  // Modal state
  const [leadSearch, setLeadSearch] = useState('')
  const [leadOptions, setLeadOptions] = useState<LeadOption[]>([])
  const [selectedLead, setSelectedLead] = useState<LeadOption | null>(null)
  const [callResult, setCallResult] = useState<CallResult>('ANSWERED')
  const [notes, setNotes] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [error, setError] = useState('')

  const supabase = createClient()

  // Search leads as user types
  useEffect(() => {
    if (leadSearch.length < 2) {
      setLeadOptions([])
      return
    }
    const timeout = setTimeout(async () => {
      setSearchLoading(true)
      const { data } = await supabase
        .from('leads')
        .select('id, lead_name, unified_phone')
        .ilike('lead_name', containsPattern(leadSearch) ?? '%')
        .limit(8)
      setLeadOptions(data || [])
      setSearchLoading(false)
    }, 300)
    return () => clearTimeout(timeout)
  }, [leadSearch])

  function resetModal() {
    setLeadSearch('')
    setLeadOptions([])
    setSelectedLead(null)
    setCallResult('ANSWERED')
    setNotes('')
    setError('')
  }

  function handleClose() {
    resetModal()
    setIsModalOpen(false)
  }

  async function handleSubmit() {
    if (!selectedLead) {
      setError('اختر العميل أولاً')
      return
    }

    startTransition(async () => {
      const result = await logCall({
        lead_id: selectedLead.id,
        lead_name: selectedLead.lead_name,
        call_result: callResult,
        notes: notes || undefined,
      })

      if (!result.success) {
        setError(result.error)
        return
      }

      // Optimistic update
      const newCall: CallLog = {
        id: Date.now().toString(),
        lead_id: selectedLead.id,
        lead_name: selectedLead.lead_name,
        call_result: callResult,
        notes: notes || null,
        called_at: new Date().toISOString(),
        caller: { full_name: currentUserName },
      }
      setCalls(prev => [newCall, ...prev])
      handleClose()
    })
  }

  // Stats summary
  const answered  = calls.filter(c => c.call_result === 'ANSWERED').length
  const noAnswer  = calls.filter(c => c.call_result === 'NO_ANSWER').length
  const busy      = calls.filter(c => c.call_result === 'BUSY').length

  return (
    <div className="min-h-screen bg-canvas">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-8 sm:px-6">

        {/* ── Header ── */}
        <header className="mb-8" dir="rtl">
          <nav className="mb-2 flex items-center gap-1.5 text-xs text-zinc-500">
            <Link prefetch={false} href="/reports" className="hover:text-ink transition">التقارير</Link>
            <ChevronRight size={12} className="rotate-180" />
            <span className="text-zinc-700">مكالمات الفريق اليوم</span>
          </nav>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
                <Phone size={20} className="text-primary-ink" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-ink">مكالمات الفريق اليوم</h1>
                <p className="text-xs sm:text-sm text-muted">
                  {new Date().toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-primary-solid px-4 py-2.5 font-bold text-white shadow-lg transition-all hover:bg-primary-solid-hover active:scale-95"
            >
              <Plus size={18} />
              تسجيل مكالمة
            </button>
          </div>
        </header>

        {/* ── Stats ── */}
        <div className="mb-6 grid grid-cols-3 gap-3 sm:gap-4" dir="rtl">
          {[
            { label: 'متصل', count: answered, color: 'text-emerald-700', bg: 'bg-emerald-500/10', icon: <CheckCircle2 size={18} /> },
            { label: 'لم يرد', count: noAnswer, color: 'text-red-700',    bg: 'bg-red-500/10',    icon: <XCircle size={18} /> },
            { label: 'مشغول',  count: busy,     color: 'text-amber-700',   bg: 'bg-amber-500/10',   icon: <PhoneOff size={18} /> },
          ].map(s => (
            <div key={s.label} className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface p-3 sm:flex-row sm:justify-start sm:gap-4 sm:p-4">
              <div className={`flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl ${s.bg} ${s.color}`}>
                {s.icon}
              </div>
              <div className="text-center sm:text-start">
                <p className="text-[11px] sm:text-xs text-muted">{s.label}</p>
                <p className="text-lg sm:text-2xl font-bold text-ink">{s.count}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ── Calls List ── */}
        <div className="rounded-2xl border border-line bg-surface overflow-hidden" dir="rtl">
          {calls.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-100">
                <Phone size={28} className="text-zinc-500" />
              </div>
              <p className="font-semibold text-ink">لا توجد مكالمات مسجلة اليوم</p>
              <p className="text-sm text-zinc-500">سجل أول مكالمة الآن</p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {calls.map((call) => (
                <div key={call.id} className="flex items-start gap-4 p-5 transition hover:bg-zinc-50">
                  <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${RESULT_CONFIG[call.call_result].bg}`}>
                    <span className={RESULT_CONFIG[call.call_result].color}>
                      {RESULT_CONFIG[call.call_result].icon}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-ink">{call.lead_name}</span>
                          <ResultBadge result={call.call_result} />
                        </div>
                        {call.notes && (
                          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                            <MessageSquare size={12} className="shrink-0" />
                            {call.notes}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-left text-xs text-zinc-500">
                        <div className="flex items-center gap-1.5 justify-end">
                          <User2 size={12} />
                          <span>{call.caller?.full_name || '—'}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 justify-end">
                          <Clock size={12} />
                          <span>{formatDistanceToNow(new Date(call.called_at), { addSuffix: true, locale: ar })}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="mt-3 text-center text-xs text-zinc-500" dir="rtl">
          إجمالي المكالمات اليوم: <strong className="text-ink">{calls.length}</strong>
        </p>
      </div>

      {/* ── Log Call Modal ── */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-2xl" dir="rtl">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <h2 className="text-lg font-bold text-ink">تسجيل مكالمة</h2>
              <button onClick={handleClose} className="rounded-lg p-1.5 text-muted hover:bg-zinc-100 hover:text-ink">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 px-6 py-5">
              {/* Lead Search */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted">
                  اسم العميل <span className="text-red-700">*</span>
                </label>
                {selectedLead ? (
                  <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
                    <div>
                      <p className="font-semibold text-ink">{selectedLead.lead_name}</p>
                      <p className="text-xs text-muted">{selectedLead.unified_phone}</p>
                    </div>
                    <button onClick={() => { setSelectedLead(null); setLeadSearch('') }} className="text-muted hover:text-ink">
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={leadSearch}
                      onChange={e => setLeadSearch(e.target.value)}
                      placeholder="ابحث باسم العميل..."
                      className="w-full rounded-xl border border-line bg-canvas py-3 pr-10 pl-4 text-ink placeholder:text-zinc-500 outline-none focus:border-primary"
                      autoFocus
                    />
                    {searchLoading && (
                      <Loader2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 animate-spin text-muted" />
                    )}
                    {leadOptions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto rounded-xl border border-line bg-canvas shadow-xl">
                        {leadOptions.map(lead => (
                          <button
                            key={lead.id}
                            onClick={() => { setSelectedLead(lead); setLeadOptions([]); setLeadSearch('') }}
                            className="w-full px-4 py-3 text-right transition hover:bg-zinc-50"
                          >
                            <p className="font-medium text-ink">{lead.lead_name}</p>
                            <p className="text-xs text-muted">{lead.unified_phone}</p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Call Result */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted">
                  نتيجة المكالمة
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(RESULT_CONFIG) as CallResult[]).map(result => {
                    const cfg = RESULT_CONFIG[result]
                    const isSelected = callResult === result
                    return (
                      <button
                        key={result}
                        onClick={() => setCallResult(result)}
                        className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-3 transition-all ${
                          isSelected
                            ? `border-current ${cfg.color} ${cfg.bg} ring-1 ${cfg.ring}`
                            : 'border-line bg-zinc-50 text-muted hover:bg-zinc-100'
                        }`}
                      >
                        {cfg.icon}
                        <span className="text-xs font-bold">{cfg.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted">
                  ملاحظة (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="سبب عدم الرد، موعد المعاودة..."
                  className="w-full resize-none rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink placeholder:text-zinc-500 outline-none focus:border-primary"
                />
              </div>

              {error && <p className="text-sm text-red-700">{error}</p>}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">
              <button onClick={handleClose} className="rounded-lg px-4 py-2 text-sm text-muted hover:text-ink">
                إلغاء
              </button>
              <button
                onClick={handleSubmit}
                disabled={isPending || !selectedLead}
                className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 font-bold text-white transition-all hover:bg-primary-solid-hover disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isPending ? <Loader2 size={16} className="animate-spin" /> : <Phone size={16} />}
                تسجيل
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
