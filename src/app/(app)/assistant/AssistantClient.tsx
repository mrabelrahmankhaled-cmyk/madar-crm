'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Sparkles, Send, Loader2, ChevronDown, ChevronUp, Table2 } from 'lucide-react'
import { askManagerAssistant } from '@/app/actions/manager'
import type { StepResult } from '@/lib/ai/manager'
import type { AiUsageInfo } from '@/lib/ai/quota'
import {
  ActivityTable, AnswerText, PipelineView, StaleLeadsTable, StatusChangesView, TimelineView,
} from '@/components/reports/ReportTables'

interface Msg { role: 'user' | 'assistant'; text: string; results?: StepResult[]; error?: boolean }

function StepBlock({ step }: { step: StepResult }) {
  const [open, setOpen] = useState(false)
  const subtitle = [
    step.employee,
    step.period ? `${step.period.label} (${step.period.range})` : null,
    step.toStatus ? `إلى: ${step.toStatus}` : null,
    step.staleDays ? `${step.staleDays} أيام فأكثر` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div className="rounded-xl border border-line bg-canvas">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Table2 size={15} className="text-primary-ink" />
          {step.title}
          {subtitle && <span className="text-xs font-normal text-muted">— {subtitle}</span>}
        </span>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      {open && (
        <div className="border-t border-line p-3">
          {step.error ? <p className="text-sm text-red-700">{step.error}</p>
            : step.tool === 'team_activity' ? <ActivityTable data={step.data} />
            : step.tool === 'status_changes' ? <StatusChangesView data={step.data} />
            : step.tool === 'employee_timeline' ? <TimelineView data={step.data} />
            : step.tool === 'stale_leads' ? <StaleLeadsTable data={step.data} />
            : <PipelineView data={step.data} />}
        </div>
      )}
    </div>
  )
}

export default function AssistantClient({
  enabled, initialUsage, employeeCount, sampleEmployee,
}: { enabled: boolean; initialUsage: AiUsageInfo | null; employeeCount: number; sampleEmployee: string | null }) {
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [usage, setUsage] = useState(initialUsage)
  const [pending, start] = useTransition()
  const endRef = useRef<HTMLDivElement>(null)
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, pending])

  const suggestions = [
    'من أكثر موظف أجرى مكالمات اليوم؟ ومن لم يسجّل أي نشاط؟',
    'ما تغييرات حالات العملاء هذا الأسبوع؟',
    'من العملاء الساخنون الذين لم يتابعهم أحد منذ 3 أيام؟',
    sampleEmployee ? `ماذا أنجز ${sampleEmployee} اليوم بالتفصيل؟` : 'ماذا أنجز كل موظف اليوم؟',
    'قارن نشاط الفريق هذا الأسبوع بالأسبوع الماضي',
  ]

  const ask = (q: string) => {
    const question = q.trim()
    if (!question || pending) return
    const history = messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }))
    setMessages((m) => [...m, { role: 'user', text: question }])
    setInput('')
    start(async () => {
      const res = await askManagerAssistant({ question, history })
      if (res.success) {
        setUsage(res.usage)
        setMessages((m) => [...m, { role: 'assistant', text: res.answer, results: res.results }])
      } else {
        setMessages((m) => [...m, { role: 'assistant', text: res.error, error: true }])
      }
    })
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-4xl flex-col px-4 py-6" dir="rtl">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-ink">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary-ink"><Sparkles size={18} /></span>
            اسأل مدار
          </h1>
          <p className="mt-1 text-sm text-muted">اسأل عن أداء فريقك ({employeeCount} موظف في نطاقك). الأرقام من قاعدة البيانات مباشرة، والمساعد يشرحها فقط.</p>
        </div>
        {usage && <span className="text-xs text-zinc-500">{usage.limit == null ? `${usage.used} طلب هذا الشهر` : `${usage.used} / ${usage.limit} طلب هذا الشهر`}</span>}
      </header>

      {!enabled ? (
        <p className="rounded-2xl border border-line bg-surface p-6 text-center text-muted">ميزات الذكاء الاصطناعي غير مفعّلة حالياً.</p>
      ) : (
        <>
          <div className="flex-1 space-y-4" aria-live="polite">
            {messages.length === 0 && (
              <div className="rounded-2xl border border-line bg-surface p-5">
                <p className="mb-3 text-sm font-semibold text-ink">جرّب أن تسأل:</p>
                <div className="flex flex-col gap-2">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => ask(s)}
                            className="rounded-xl border border-line bg-canvas px-3 py-2 text-start text-sm text-ink transition hover:border-primary-border hover:bg-primary-soft">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => m.role === 'user' ? (
              <div key={i} className="flex justify-start">
                <p className="max-w-[85%] rounded-2xl rounded-ss-sm bg-primary-solid px-4 py-2 text-sm text-white">{m.text}</p>
              </div>
            ) : (
              <div key={i} className={`rounded-2xl border p-4 ${m.error ? 'border-red-200 bg-red-50' : 'border-line bg-surface shadow-card'}`} data-testid="assistant-answer">
                {m.error ? <p className="text-sm text-red-700" role="alert">{m.text}</p> : <AnswerText text={m.text} />}
                {!!m.results?.length && (
                  <div className="mt-4 space-y-2">
                    <p className="text-xs font-semibold text-muted">البيانات التي اعتمدت عليها الإجابة:</p>
                    {m.results.map((s, j) => <StepBlock key={j} step={s} />)}
                  </div>
                )}
              </div>
            ))}
            {pending && (
              <div className="flex items-center gap-2 text-sm text-muted"><Loader2 size={16} className="animate-spin" /> جارٍ تحليل بيانات الفريق…</div>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); ask(input) }}
                className="sticky bottom-0 mt-4 flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-card">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input) } }}
              rows={1}
              maxLength={500}
              placeholder="اكتب سؤالك بالعامية أو الفصحى، مثال: من غيّر حالة عملاء إلى مرفوض هذا الأسبوع؟"
              aria-label="سؤالك"
              className="max-h-32 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-2.5 text-sm text-ink placeholder-zinc-400 focus:outline-none"
            />
            <button type="submit" disabled={pending || !input.trim()} aria-label="إرسال"
                    className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-solid text-white transition hover:bg-primary-solid-hover disabled:opacity-50">
              {pending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="-scale-x-100" />}
            </button>
          </form>
        </>
      )}
    </div>
  )
}
