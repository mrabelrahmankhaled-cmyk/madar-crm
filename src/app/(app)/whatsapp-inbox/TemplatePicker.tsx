'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { Loader2, RefreshCw, Search, X } from 'lucide-react'
import { listChatTemplates } from '@/app/actions/whatsappInbox'
import { missingParams, renderTemplate, type TemplateView } from '@/lib/whatsapp/templates'

export type TemplateChoice = { name: string; language: string; header: string[]; body: string[] }

export default function TemplatePicker({ chatId, sending, onClose, onSend }: {
  chatId: string
  sending: boolean
  onClose: () => void
  onSend: (choice: TemplateChoice) => void
}) {
  const [templates, setTemplates] = useState<TemplateView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<TemplateView | null>(null)
  const [header, setHeader] = useState<string[]>([])
  const [body, setBody] = useState<string[]>([])
  const [loading, start] = useTransition()

  const load = (refresh: boolean) => start(async () => {
    setError(null)
    const r = await listChatTemplates(chatId, refresh)
    if (r.success) setTemplates(r.data)
    else setError(r.error)
  })
  useEffect(() => { load(false) }, [chatId]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(
    () => (templates ?? []).filter((t) => !q.trim() || `${t.name} ${t.body}`.toLowerCase().includes(q.trim().toLowerCase())),
    [templates, q],
  )

  const choose = (t: TemplateView) => {
    setSelected(t)
    setHeader(t.headerParams.map(() => ''))
    setBody(t.bodyParams.map(() => ''))
  }

  const preview = selected ? renderTemplate(selected, header, body) : ''
  const missing = selected ? missingParams(selected, header, body) : null

  return (
    <div role="dialog" aria-modal="true" aria-label="القوالب المعتمدة" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" dir="rtl">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-surface sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-base font-bold text-ink">القوالب المعتمدة من ميتا</h2>
          <div className="flex items-center gap-1">
            <button onClick={() => load(true)} disabled={loading} className="rounded-lg p-2 text-muted hover:bg-canvas" aria-label="تحديث القوالب من ميتا">
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-canvas" aria-label="إغلاق"><X size={18} /></button>
          </div>
        </div>

        {!selected ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <label className="relative m-4 block">
              <Search size={15} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث في القوالب" className="w-full rounded-xl border border-line bg-canvas py-2 pe-3 ps-9 text-sm" />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {loading && !templates && <p className="flex items-center gap-2 p-4 text-sm text-muted"><Loader2 size={15} className="animate-spin" />جاري تحميل القوالب…</p>}
              {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-700">{error}</p>}
              {templates && shown.length === 0 && <p className="p-4 text-sm text-muted">لا توجد قوالب معتمدة. أنشئها واعتمدها من WhatsApp Manager.</p>}
              <ul className="space-y-2">
                {shown.map((t) => (
                  <li key={t.key}>
                    <button
                      onClick={() => !t.unsupported && choose(t)} disabled={!!t.unsupported} data-template={t.name}
                      className="w-full rounded-xl border border-line p-3 text-start hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span dir="ltr" className="text-sm font-bold text-ink">{t.name}</span>
                        <span className="text-[11px] text-muted">{t.language}{t.category ? ` · ${t.category}` : ''}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted">{t.body}</p>
                      {t.unsupported && <p className="mt-1 text-xs font-semibold text-amber-800">{t.unsupported}</p>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">
            <button onClick={() => setSelected(null)} className="mb-3 self-start text-xs text-muted underline">← كل القوالب</button>
            <h3 dir="ltr" className="text-right text-sm font-bold text-ink">{selected.name} <span className="text-xs font-normal text-muted">({selected.language})</span></h3>

            {selected.headerParams.length + selected.bodyParams.length > 0 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {selected.headerParams.map((p, i) => (
                  <label key={`h${p}`} className="block">
                    <span className="mb-1 block text-xs font-semibold text-ink">رأس الرسالة {`{{${p}}}`}</span>
                    <input name={`header_${p}`} value={header[i] ?? ''} onChange={(e) => setHeader((v) => v.map((x, j) => (j === i ? e.target.value : x)))} className="w-full rounded-xl border border-line px-3 py-2 text-sm" />
                  </label>
                ))}
                {selected.bodyParams.map((p, i) => (
                  <label key={`b${p}`} className="block">
                    <span className="mb-1 block text-xs font-semibold text-ink">المتغير {`{{${p}}}`}</span>
                    <input name={`body_${p}`} value={body[i] ?? ''} onChange={(e) => setBody((v) => v.map((x, j) => (j === i ? e.target.value : x)))} className="w-full rounded-xl border border-line px-3 py-2 text-sm" />
                  </label>
                ))}
              </div>
            )}

            <div className="mt-4">
              <div className="mb-1 text-xs font-semibold text-muted">معاينة ما سيصل للعميل</div>
              <div data-testid="template-preview" className="whitespace-pre-wrap rounded-2xl bg-emerald-50 p-3 text-sm text-ink ring-1 ring-emerald-600/15">{preview}</div>
              {selected.buttons.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{selected.buttons.map((b) => <span key={b} className="rounded-full border border-line px-3 py-1 text-xs">{b}</span>)}</div>}
            </div>
            {missing && <p className="mt-3 text-xs font-semibold text-amber-800">{missing}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button onClick={onClose} className="rounded-xl border border-line px-4 py-2 text-sm">إلغاء</button>
              <button
                onClick={() => onSend({ name: selected.name, language: selected.language, header, body })}
                disabled={!!missing || sending}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2 text-sm font-bold text-white hover:bg-primary-solid-hover disabled:opacity-50"
              >
                {sending && <Loader2 size={15} className="animate-spin" />}إرسال القالب
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
