'use client'

import { useMemo, useState } from 'react'
import { Search, Link2Off, UserCheck } from 'lucide-react'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'
import type { Chat, InboxViewer } from './types'

type Filter = 'all' | 'unread' | 'unlinked' | 'mine'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'unread', label: 'غير مقروءة' },
  { id: 'unlinked', label: 'غير مربوطة' },
  { id: 'mine', label: 'محادثاتي' },
]

function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return d.toLocaleString(APP_LOCALE, sameDay
    ? { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE }
    : { day: 'numeric', month: 'short', timeZone: APP_TIME_ZONE })
}

export default function ChatList({ chats, activeChatId, onSelect, viewer }: {
  chats: Chat[]; activeChatId: string | null; onSelect: (c: Chat) => void; viewer: InboxViewer
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    const digits = term.replace(/\D/g, '')
    return chats.filter((c) => {
      if (filter === 'unread' && c.unread_count === 0) return false
      if (filter === 'unlinked' && c.lead_id) return false
      if (filter === 'mine' && c.assigned_to !== viewer.userId) return false
      if (!term) return true
      const name = `${c.leads?.lead_name ?? ''} ${c.contact_name ?? ''}`.toLowerCase()
      return name.includes(term) || (digits.length >= 3 && c.customer_phone.includes(digits))
    })
  }, [chats, filter, q, viewer.userId])

  return (
    <>
      <div className="border-b border-line p-4">
        <h1 className="text-lg font-bold text-ink">محادثات واتساب</h1>
        <label className="relative mt-3 block">
          <Search size={15} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-muted" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الرقم"
            className="w-full rounded-xl border border-line bg-canvas py-2 pe-3 ps-9 text-sm text-ink outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
        </label>
        <div className="mt-3 flex gap-1.5" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === f.id ? 'bg-primary-solid text-white' : 'bg-canvas text-ink hover:bg-zinc-100'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <ul className="flex-1 overflow-y-auto" aria-label="المحادثات">
        {shown.length === 0 && <li className="p-8 text-center text-sm text-muted">لا توجد محادثات</li>}
        {shown.map((c) => {
          const title = c.leads?.lead_name || c.contact_name || `+${c.customer_phone}`
          const assignee = c.assigned_to ? viewer.members[c.assigned_to] : null
          return (
            <li key={c.id}>
              <button
                onClick={() => onSelect(c)} data-chat-id={c.id}
                className={`flex w-full flex-col gap-1 border-b border-line px-4 py-3 text-start transition hover:bg-canvas ${activeChatId === c.id ? 'bg-emerald-500/5' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-ink">{title}</span>
                  <span className="shrink-0 text-[11px] text-muted">{when(c.last_message_at)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">{c.last_message_preview ?? ''}</span>
                  {c.unread_count > 0 && (
                    <span aria-label={`${c.unread_count} غير مقروءة`} className="min-w-[20px] shrink-0 rounded-full bg-emerald-600 px-1.5 text-center text-[11px] font-bold text-white">
                      {c.unread_count}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {!c.lead_id && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      <Link2Off size={11} />محادثة غير مربوطة
                    </span>
                  )}
                  {assignee && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                      <UserCheck size={11} />{c.assigned_to === viewer.userId ? 'أنت تتولاها' : `يتولاها ${assignee}`}
                    </span>
                  )}
                  {c.phone_accounts?.display_name && (
                    <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-muted">{c.phone_accounts.display_name}</span>
                  )}
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
