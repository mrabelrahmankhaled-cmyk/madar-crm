'use client'

import { useState, useTransition } from 'react'
import { Sparkles, RefreshCw, MessageCircle, Copy, Check, Loader2, Wand2, ChevronDown, ChevronUp } from 'lucide-react'
import {
  analyzeLead,
  suggestLeadReply,
  type AiInterest,
  type AiUsageInfo,
  type LeadInsight,
  type ReplyGoal,
} from '@/app/actions/ai'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

const INTEREST: Record<AiInterest, { label: string; cls: string }> = {
  hot:  { label: 'ساخن',  cls: 'bg-red-50 text-red-700 ring-red-200' },
  warm: { label: 'دافئ',  cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
  cold: { label: 'بارد',  cls: 'bg-sky-50 text-sky-800 ring-sky-200' },
}

const GOALS: { id: ReplyGoal; label: string }[] = [
  { id: 'follow_up',    label: 'متابعة' },
  { id: 'book_meeting', label: 'تحديد موعد' },
  { id: 'objection',    label: 'رد على تردد' },
  { id: 'reengage',     label: 'إعادة تواصل' },
  { id: 'custom',       label: 'توجيه مخصص' },
]

interface Props {
  leadId: string
  phone: string
  enabled: boolean
  initialInsight: LeadInsight | null
  initialUsage: AiUsageInfo | null
}

function usageLabel(u: AiUsageInfo | null) {
  if (!u) return null
  return u.limit == null ? `${u.used} طلب هذا الشهر` : `${u.used} / ${u.limit} طلب هذا الشهر`
}

export default function LeadAiPanel({ leadId, phone, enabled, initialInsight, initialUsage }: Props) {
  const [insight, setInsight] = useState<LeadInsight | null>(initialInsight)
  const [usage, setUsage] = useState<AiUsageInfo | null>(initialUsage)
  const [error, setError] = useState<string | null>(null)
  const [analyzing, startAnalyze] = useTransition()

  const [replyOpen, setReplyOpen] = useState(false)
  const [goal, setGoal] = useState<ReplyGoal>('follow_up')
  const [instructions, setInstructions] = useState('')
  const [reply, setReply] = useState('')
  const [replyError, setReplyError] = useState<string | null>(null)
  const [drafting, startDraft] = useTransition()
  const [copied, setCopied] = useState(false)

  const runAnalysis = () => {
    setError(null)
    startAnalyze(async () => {
      const res = await analyzeLead(leadId)
      if (res.success) { setInsight(res.data); setUsage(res.usage) }
      else setError(res.error)
    })
  }

  const runReply = () => {
    setReplyError(null); setCopied(false)
    startDraft(async () => {
      const res = await suggestLeadReply({ leadId, goal, instructions: goal === 'custom' ? instructions : undefined })
      if (res.success) { setReply(res.data.text); setUsage(res.usage) }
      else setReplyError(res.error)
    })
  }

  const copy = async () => {
    try { await navigator.clipboard.writeText(reply); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* ignore */ }
  }
  const waDigits = phone.replace(/[^\d]/g, '')
  const waHref = waDigits ? `https://wa.me/${waDigits}?text=${encodeURIComponent(reply)}` : null

  return (
    <section className="mb-6 rounded-2xl border border-primary-border bg-surface p-5 shadow-card" aria-labelledby="ai-panel-title" data-testid="lead-ai-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="ai-panel-title" className="flex items-center gap-2 text-base font-bold text-ink">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
            <Sparkles size={16} />
          </span>
          المساعد الذكي
        </h2>
        {enabled && usage && <span className="text-xs text-zinc-500" data-testid="ai-usage">{usageLabel(usage)}</span>}
      </div>

      {!enabled ? (
        <p className="text-sm text-muted">ميزات الذكاء الاصطناعي غير مفعّلة حالياً.</p>
      ) : (
        <>
          {/* ── Analysis ───────────────────────────────────────────── */}
          {insight ? (
            <div className="space-y-3" data-testid="ai-insight">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${INTEREST[insight.interest].cls}`}>
                  اهتمام {INTEREST[insight.interest].label}
                </span>
                {insight.interest_reason && <span className="text-xs text-muted">{insight.interest_reason}</span>}
              </div>
              <p className="text-sm leading-7 text-ink">{insight.summary}</p>
              {insight.next_step && (
                <p className="rounded-xl bg-primary-soft px-3 py-2 text-sm text-ink">
                  <span className="font-semibold text-primary-ink">الخطوة التالية: </span>{insight.next_step}
                </p>
              )}
              <p className="text-[11px] text-zinc-500">
                آخر تحليل: {new Date(insight.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                {insight.author?.full_name ? ` · ${insight.author.full_name}` : ''}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">
              لخّص سجل العميل في ثوانٍ، واعرف درجة اهتمامه والخطوة التالية المقترحة.
            </p>
          )}

          {error && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={runAnalysis}
              disabled={analyzing}
              className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
            >
              {analyzing ? <Loader2 size={15} className="animate-spin" /> : insight ? <RefreshCw size={15} /> : <Sparkles size={15} />}
              {analyzing ? 'جارٍ التحليل…' : insight ? 'تحديث التحليل' : 'تحليل العميل'}
            </button>
            <button
              type="button"
              onClick={() => setReplyOpen((v) => !v)}
              aria-expanded={replyOpen}
              className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-zinc-50"
            >
              <MessageCircle size={15} className="text-[#128C7E]" />
              اقتراح رسالة واتساب
              {replyOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>

          {/* ── Reply suggestion ───────────────────────────────────── */}
          {replyOpen && (
            <div className="mt-4 space-y-3 rounded-xl border border-line bg-canvas p-4" data-testid="ai-reply">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="هدف الرسالة">
                {GOALS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={goal === g.id}
                    onClick={() => setGoal(g.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${
                      goal === g.id ? 'bg-primary-solid text-white ring-primary-solid' : 'bg-surface text-zinc-700 ring-line hover:bg-zinc-50'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              {goal === 'custom' && (
                <textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  maxLength={300}
                  rows={2}
                  placeholder="مثال: ذكّره بالعرض الخاص الذي ينتهي يوم الخميس"
                  aria-label="توجيه الرسالة"
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder-zinc-400 focus:border-primary focus:outline-none"
                />
              )}
              <button
                type="button"
                onClick={runReply}
                disabled={drafting || (goal === 'custom' && !instructions.trim())}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
              >
                {drafting ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
                {drafting ? 'جارٍ الكتابة…' : reply ? 'اقتراح رسالة أخرى' : 'اكتب الرسالة'}
              </button>

              {replyError && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{replyError}</p>}

              {reply && (
                <div className="space-y-2">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={5}
                    aria-label="نص الرسالة المقترحة"
                    className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-7 text-ink focus:border-primary focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-zinc-50">
                      {copied ? <Check size={13} className="text-primary-ink" /> : <Copy size={13} />}
                      {copied ? 'تم النسخ' : 'نسخ'}
                    </button>
                    {waHref && (
                      <a href={waHref} target="_blank" rel="noopener noreferrer"
                         className="inline-flex items-center gap-1.5 rounded-lg bg-[#075E54] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#054D44]">
                        <MessageCircle size={13} />
                        فتح في واتساب
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500">راجع الرسالة وعدّلها قبل الإرسال. لا تُرسل أي رسالة تلقائياً.</p>
                </div>
              )}
            </div>
          )}

          <p className="mt-4 text-[11px] text-zinc-500">
            يعتمد المساعد على بيانات العميل وملاحظاته ومكالماته ورسائل واتساب المسجّلة، ولا تُرسَل حقول الهاتف والبريد الإلكتروني إلى نموذج الذكاء الاصطناعي.
          </p>
        </>
      )}
    </section>
  )
}
