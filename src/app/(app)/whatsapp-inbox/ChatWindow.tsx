'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { ArrowRight, Clock, FileText, Hourglass, Link2, Link2Off, Loader2, Paperclip, Send, UserCheck, UserPlus, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { convertChatToLead, linkChatToLead, searchLeadsForChat, setChatAssignment } from '@/app/actions/whatsappInbox'
import { classifyOutboundMedia, outboundChatMediaPath, OUTBOUND_ACCEPT, WHATSAPP_MEDIA_BUCKET } from '@/lib/whatsapp/media'
import { serviceWindow, windowLabel } from '@/lib/whatsapp/window'
import MessageBubble from './MessageBubble'
import TemplatePicker, { type TemplateChoice } from './TemplatePicker'
import { MESSAGE_SELECT, type Chat, type InboxViewer, type Message } from './types'

type Notice = { kind: 'ok' | 'warn' | 'error'; text: string } | null
type Pending = { payload: Record<string, unknown>; message: string } | null

export default function ChatWindow({ chat, viewer, onBack, onChatChanged, onRefreshChat }: {
  chat: Chat
  viewer: InboxViewer
  onBack: () => void
  onChatChanged: (patch: Partial<Chat>) => void
  onRefreshChat: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [messages, setMessages] = useState<Message[]>([])
  const [loaded, setLoaded] = useState(false)
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [caption, setCaption] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [confirm, setConfirm] = useState<Pending>(null)
  const [showTemplates, setShowTemplates] = useState(false)
  const [linking, setLinking] = useState(false)
  const [busy, start] = useTransition()
  const [now, setNow] = useState(() => Date.now())
  const bottom = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // 24-hour window, refreshed every 30 seconds.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const win = serviceWindow(chat.last_inbound_at, now)

  const loadMessages = useCallback(async () => {
    const { data } = await (supabase as any)
      .from('messages').select(MESSAGE_SELECT).eq('chat_id', chat.id)
      .order('sent_at', { ascending: false }).limit(200)
    setMessages(((data ?? []) as Message[]).reverse())
    setLoaded(true)
  }, [supabase, chat.id])

  useEffect(() => { void loadMessages() }, [loadMessages])

  useEffect(() => {
    const channel = (supabase as any)
      .channel(`wa-chat-${chat.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `chat_id=eq.${chat.id}` }, (p: any) => {
        const row = p.new as Message
        if (!row?.id) return
        setMessages((prev) => {
          const i = prev.findIndex((m) => m.id === row.id)
          if (i === -1) return [...prev, row].sort((a, b) => a.sent_at.localeCompare(b.sent_at))
          const next = [...prev]
          next[i] = { ...next[i], ...row }
          return next
        })
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [supabase, chat.id])

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [messages.length])

  // ── Sending (always through the server) ───────────────────────────────
  const post = async (payload: Record<string, unknown>): Promise<boolean> => {
    setSending(true)
    setNotice(null)
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat.id, ...payload }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.status === 409 && json.code === 'ASSIGNED_TO_OTHER') {
        setConfirm({ payload, message: json.error })
        return false
      }
      await loadMessages()
      if (!res.ok) {
        setNotice({ kind: 'error', text: json.error || 'تعذّر إرسال الرسالة.' })
        if (json.code === 'WINDOW_CLOSED') onRefreshChat()
        return false
      }
      return true
    } catch {
      setNotice({ kind: 'error', text: 'تعذّر الاتصال بالخادم.' })
      return false
    } finally {
      setSending(false)
    }
  }

  const sendText = async () => {
    const body = text.trim()
    if (!body || sending) return
    if (await post({ kind: 'text', text: body })) setText('')
  }

  const sendFile = async () => {
    if (!file || sending) return
    const kind = classifyOutboundMedia(file.type)
    if (!kind) return setNotice({ kind: 'error', text: 'نوع الملف غير مدعوم في واتساب.' })
    if (file.size > kind.maxBytes) return setNotice({ kind: 'error', text: `الحد الأقصى لهذا النوع ${Math.round(kind.maxBytes / 1024 / 1024)} ميجابايت.` })
    setSending(true)
    const path = outboundChatMediaPath(viewer.tenantId, chat.phone_account_id, file.name)
    const { error } = await supabase.storage.from(WHATSAPP_MEDIA_BUCKET).upload(path, file, { contentType: file.type, upsert: false })
    setSending(false)
    if (error) return setNotice({ kind: 'error', text: 'تعذّر رفع الملف.' })
    const ok = await post({ kind: 'media', media: { path, mime: file.type, filename: file.name, caption: caption.trim() || undefined, size: file.size } })
    if (ok) {
      setFile(null)
      setCaption('')
    }
  }

  const sendTemplate = async (t: TemplateChoice) => {
    if (await post({ kind: 'template', template: t })) setShowTemplates(false)
  }

  // ── Assignment / lead ──────────────────────────────────────────────────
  const assign = (take: boolean) => start(async () => {
    const r = await setChatAssignment(chat.id, take)
    if (!r.success) return setNotice({ kind: 'error', text: r.error })
    onChatChanged({ assigned_to: r.data.assigned_to, assigned_at: take ? new Date().toISOString() : null })
    setNotice(take
      ? { kind: 'ok', text: r.data.previous ? `تولّيت المحادثة بدلًا من ${r.data.previous}.` : 'تولّيت المحادثة.' }
      : { kind: 'ok', text: 'أُلغي تولّي المحادثة.' })
  })

  const convert = () => start(async () => {
    const r = await convertChatToLead(chat.id)
    if (r.success) {
      onChatChanged({ lead_id: r.data.lead_id, leads: { id: r.data.lead_id, lead_name: r.data.lead_name } })
      setNotice({ kind: 'ok', text: `تم إنشاء العميل «${r.data.lead_name}» وربط المحادثة به.` })
    } else {
      setNotice({ kind: 'error', text: r.error })
      if (r.code === 'LEAD_EXISTS') setLinking(true)
    }
  })

  const title = chat.leads?.lead_name || chat.contact_name || `+${chat.customer_phone}`
  const assignee = chat.assigned_to ? viewer.members[chat.assigned_to] ?? 'موظف' : null
  const mineAssigned = chat.assigned_to === viewer.userId
  const noticeCls = notice?.kind === 'ok' ? 'bg-emerald-500/10 text-emerald-800' : notice?.kind === 'warn' ? 'bg-amber-500/10 text-amber-900' : 'bg-red-500/10 text-red-700'
  const winCls = !win.open ? 'bg-red-500/10 text-red-700' : win.remainingMs < 3600_000 ? 'bg-amber-500/10 text-amber-800' : 'bg-emerald-500/10 text-emerald-800'

  return (
    <div className="flex h-full flex-col">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="border-b border-line bg-surface px-4 py-3">
        <div className="flex items-start gap-3">
          <button onClick={onBack} className="rounded-lg p-1.5 text-muted hover:bg-canvas md:hidden" aria-label="رجوع"><ArrowRight size={18} /></button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-bold text-ink">{title}</h2>
            <p dir="ltr" className="text-right text-xs text-muted">+{chat.customer_phone}{chat.phone_accounts?.display_name ? ` · ${chat.phone_accounts.display_name}` : ''}</p>
          </div>
          <span data-testid="window-badge" className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${winCls}`}>
            {win.open ? <Hourglass size={12} /> : <Clock size={12} />}{windowLabel(win)}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          {chat.lead_id ? (
            <Link href={`/leads/${chat.lead_id}`} prefetch={false} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:underline">
              <Link2 size={12} />العميل: {chat.leads?.lead_name ?? 'فتح العميل'}
            </Link>
          ) : (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-800"><Link2Off size={12} />محادثة غير مربوطة</span>
              {viewer.canConvert && (
                <button onClick={convert} disabled={busy} className="inline-flex items-center gap-1 rounded-full bg-primary-solid px-3 py-1 text-xs font-bold text-white disabled:opacity-60">
                  <UserPlus size={12} />تحويل لعميل
                </button>
              )}
              {viewer.canReply && (
                <button onClick={() => setLinking((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs text-ink hover:bg-canvas">
                  <Link2 size={12} />ربط بعميل موجود
                </button>
              )}
            </>
          )}

          <span className="ms-auto inline-flex items-center gap-1 text-xs text-muted" data-testid="assignee">
            <UserCheck size={13} />{assignee ? (mineAssigned ? 'أنت تتولى المحادثة' : `يتولاها: ${assignee}`) : 'غير مُسندة'}
          </span>
          {viewer.canReply && !mineAssigned && (
            <button onClick={() => assign(true)} disabled={busy} className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-60">تولّي المحادثة</button>
          )}
          {viewer.canReply && mineAssigned && (
            <button onClick={() => assign(false)} disabled={busy} className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:bg-canvas disabled:opacity-60">إلغاء التولّي</button>
          )}
        </div>
        {linking && !chat.lead_id && (
          <LinkLead chatId={chat.id} onLinked={(lead) => {
            setLinking(false)
            onChatChanged({ lead_id: lead.id, leads: { id: lead.id, lead_name: lead.lead_name } })
            setNotice({ kind: 'ok', text: `رُبطت المحادثة بالعميل «${lead.lead_name}».` })
          }} />
        )}
      </header>

      {/* ── Messages ───────────────────────────────────────────────────── */}
      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4" aria-live="polite">
        {!loaded && <p className="text-center text-sm text-muted">جاري تحميل الرسائل…</p>}
        {messages.map((m) => <MessageBubble key={m.id} m={m} members={viewer.members} />)}
        <div ref={bottom} />
      </div>

      {/* ── Composer ───────────────────────────────────────────────────── */}
      <footer className="border-t border-line bg-surface p-3">
        {notice && <p role="status" className={`mb-2 rounded-xl px-3 py-2 text-sm font-semibold ${noticeCls}`}>{notice.text}</p>}
        {confirm && (
          <div role="alertdialog" className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
            <span className="flex-1">{confirm.message}</span>
            <button onClick={async () => { const p = confirm.payload; setConfirm(null); const ok = await post({ ...p, force: true }); if (ok) { setText(''); setFile(null); setCaption(''); setShowTemplates(false) } }}
              className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white">إرسال على أي حال</button>
            <button onClick={() => setConfirm(null)} className="text-xs underline">إلغاء</button>
          </div>
        )}

        {!viewer.canReply ? (
          <p className="text-center text-sm text-muted">لديك صلاحية المشاهدة فقط.</p>
        ) : !win.open ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas px-3 py-2">
            <span className="text-sm text-ink">{win.reason === 'expired' ? 'انتهت نافذة الـ 24 ساعة: الرسائل الحرة متوقفة حتى يراسلك العميل.' : 'لا يمكن بدء المحادثة إلا بقالب معتمد.'}</span>
            <button onClick={() => setShowTemplates(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white">
              <FileText size={15} />إرسال قالب معتمد
            </button>
          </div>
        ) : file ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex max-w-[50%] items-center gap-1.5 truncate rounded-lg bg-canvas px-3 py-2 text-sm"><Paperclip size={14} />{file.name}</span>
            <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="تعليق (اختياري)" className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-sm" />
            <button onClick={() => { setFile(null); setCaption('') }} className="rounded-lg p-2 text-muted hover:bg-canvas" aria-label="إلغاء الملف"><X size={16} /></button>
            <button onClick={sendFile} disabled={sending} className="inline-flex items-center gap-1.5 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
              {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}إرسال
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <button onClick={() => setShowTemplates(true)} className="rounded-lg p-2.5 text-muted hover:bg-canvas" aria-label="القوالب المعتمدة" title="القوالب المعتمدة"><FileText size={18} /></button>
            <button onClick={() => fileInput.current?.click()} className="rounded-lg p-2.5 text-muted hover:bg-canvas" aria-label="إرفاق ملف" title="إرفاق ملف"><Paperclip size={18} /></button>
            <input ref={fileInput} type="file" accept={OUTBOUND_ACCEPT} className="hidden" aria-label="ملف للإرسال" onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = '' }} />
            <textarea
              value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="اكتب رسالة…" aria-label="نص الرسالة"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendText() } }}
              className="max-h-40 min-h-[42px] flex-1 resize-none rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
            <button onClick={sendText} disabled={sending || !text.trim()} aria-label="إرسال" className="rounded-xl bg-primary-solid p-2.5 text-white disabled:opacity-50">
              {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
            </button>
          </div>
        )}
      </footer>

      {showTemplates && (
        <TemplatePicker chatId={chat.id} sending={sending} onClose={() => setShowTemplates(false)} onSend={sendTemplate} />
      )}
    </div>
  )
}

function LinkLead({ chatId, onLinked }: { chatId: string; onLinked: (l: { id: string; lead_name: string }) => void }) {
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<{ id: string; lead_name: string; unified_phone: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const search = (t: string) => start(async () => {
    const r = await searchLeadsForChat(chatId, t)
    if (r.success) setResults(r.data)
    else setError(r.error)
  })
  useEffect(() => { search('') }, [chatId]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-2 rounded-xl border border-line bg-canvas p-3">
      <form onSubmit={(e) => { e.preventDefault(); search(term) }} className="flex gap-2">
        <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="ابحث عن عميل بالاسم أو الرقم" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm" />
        <button className="rounded-lg border border-line px-3 text-xs">{pending ? <Loader2 size={13} className="animate-spin" /> : 'بحث'}</button>
      </form>
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      {results && results.length === 0 && <p className="mt-2 text-xs text-muted">لا توجد نتائج ضمن نطاقك.</p>}
      <ul className="mt-2 space-y-1">
        {(results ?? []).map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-1.5 text-sm">
            <span className="truncate">{l.lead_name} <span dir="ltr" className="text-xs text-muted">{l.unified_phone}</span></span>
            <button onClick={() => start(async () => { const r = await linkChatToLead(chatId, l.id); if (r.success) onLinked({ id: r.data.lead_id, lead_name: r.data.lead_name }); else setError(r.error) })}
              className="shrink-0 rounded-lg bg-primary-solid px-2.5 py-1 text-xs font-bold text-white">ربط</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
