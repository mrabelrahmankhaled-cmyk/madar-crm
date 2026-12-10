'use client'

import { useState, useMemo } from 'react'
import { Search, MessageSquare, X } from 'lucide-react'
import type { Chat } from './types'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  ChatList
//
//  Left pane of the inbox. Displays a searchable, sorted list of all chats.
//  Each row shows: contact name / number, company number badge, last message
//  preview, time, and unread count badge.
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  chats: Chat[]
  activeChatId: string | null
  onSelect: (chat: Chat) => void
}

// ── Format time helpers ────────────────────────────────────────────────────────

function formatChatTime(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const dayMs = 86_400_000

  if (diff < dayMs && now.getDate() === date.getDate()) {
    // Today → show time
    return date.toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, hour: '2-digit', minute: '2-digit' })
  }
  if (diff < 2 * dayMs) return 'أمس'
  if (diff < 7 * dayMs) {
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
    return days[date.getDay()]
  }
  return date.toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short' })
}

// ── Contact display name ───────────────────────────────────────────────────────

function displayName(chat: Chat): string {
  return chat.contact_name ?? chat.customer_phone
}

// ── Avatar initials ────────────────────────────────────────────────────────────

function initials(chat: Chat): string {
  const name = displayName(chat)
  if (name.startsWith('+')) return '#'
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

// ─────────────────────────────────────────────────────────────────────────────

export default function ChatList({ chats, activeChatId, onSelect }: Props) {
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    if (!query.trim()) return chats
    const q = query.toLowerCase()
    return chats.filter(
      (c) =>
        (c.contact_name?.toLowerCase().includes(q) ?? false) ||
        c.customer_phone.includes(q) ||
        (c.phone_accounts?.display_name.toLowerCase().includes(q) ?? false),
    )
  }, [chats, query])

  const totalUnread = useMemo(
    () => chats.reduce((sum, c) => sum + (c.unread_count ?? 0), 0),
    [chats],
  )

  return (
    <div className="flex h-full flex-col">
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="shrink-0 border-b border-line px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-ink">الرسائل</h2>
            {totalUnread > 0 && (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold text-white">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </div>
          <span className="text-xs text-zinc-500">{chats.length} محادثة</span>
        </div>

        {/* Search bar */}
        <div className="relative mt-3">
          <Search
            size={14}
            className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم أو الرقم..."
            className="w-full rounded-xl border border-line bg-canvas py-2 pe-8 ps-4 text-xs text-zinc-700 placeholder:text-zinc-400 focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/20"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-700"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* ── Chat Rows ────────────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-zinc-500">
            <MessageSquare size={28} strokeWidth={1} />
            <p className="text-xs">
              {query ? 'لا توجد نتائج مطابقة' : 'لا توجد محادثات بعد'}
            </p>
          </div>
        ) : (
          filtered.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              isActive={chat.id === activeChatId}
              onSelect={onSelect}
            />
          ))
        )}
      </div>
    </div>
  )
}

// ─── Individual chat row ───────────────────────────────────────────────────────

function ChatRow({
  chat,
  isActive,
  onSelect,
}: {
  chat: Chat
  isActive: boolean
  onSelect: (c: Chat) => void
}) {
  const name = displayName(chat)
  const avi = initials(chat)
  const hasUnread = chat.unread_count > 0

  return (
    <button
      onClick={() => onSelect(chat)}
      className={`
        group flex w-full items-start gap-3 border-b border-line px-4 py-3.5
        text-start transition-colors
        ${isActive
          ? 'bg-zinc-100 border-e-2 border-e-primary'
          : 'hover:bg-zinc-50'
        }
      `}
    >
      {/* Avatar */}
      <div
        className={`
          relative flex h-11 w-11 shrink-0 items-center justify-center
          rounded-full text-sm font-bold ring-1
          ${isActive
            ? 'bg-primary/15 text-primary-ink ring-primary/30'
            : 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20'
          }
        `}
      >
        {avi}
        {/* Online dot — only for active chats */}
        {isActive && (
          <span className="absolute bottom-0 end-0 h-3 w-3 rounded-full border-2 border-line bg-primary" />
        )}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {/* Row 1: name + time */}
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`truncate text-sm font-semibold ${
              hasUnread ? 'text-ink' : 'text-zinc-700'
            }`}
          >
            {name.startsWith('+') ? (
              <span dir="ltr" className="inline-block text-left">{name}</span>
            ) : (
              name
            )}
          </span>
          {/* Time — suppressHydrationWarning because new Date() differs between
              server render and client hydration (computed at slightly different ms). */}
          <span
            className="shrink-0 text-[10px] text-zinc-500"
            suppressHydrationWarning
          >
            {formatChatTime(chat.last_message_at)}
          </span>
        </div>

        {/* Row 2: company number badge */}
        {chat.phone_accounts && (
          <div className="mt-0.5 flex items-center gap-1">
            <span className="inline-block max-w-[130px] truncate rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">
              {chat.phone_accounts.display_name}
            </span>
          </div>
        )}

        {/* Row 3: preview + unread badge */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <p
            className={`truncate text-xs ${
              hasUnread ? 'text-muted' : 'text-zinc-500'
            }`}
            suppressHydrationWarning
          >
            {chat.last_message_preview?.trim() || '—'}
          </p>
          {hasUnread && (
            <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold text-white">
              {chat.unread_count > 99 ? '99+' : chat.unread_count}
            </span>
          )}
        </div>
      </div>
    </button>
  )
}
