'use client'

import { useState, useEffect, useCallback } from 'react'
import { MessageSquare } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import ChatList from './ChatList'
import ChatWindow from './ChatWindow'
import type { Chat } from './types'

// ─────────────────────────────────────────────────────────────────────────────
//  InboxClient
//
//  The root orchestrator for the Live Inbox. Owns:
//    - The full chats list and its Realtime subscription
//    - The currently selected chat ID
//    - The two-pane layout (list + window)
//
//  Layout: flex-row, full-height within the app shell's <main>.
//  The outer layout.tsx sets `overflow-hidden` on <main>, so we use h-full
//  here to fill it exactly without overflow.
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  userId: string
  userRole: string
  initialChats: Chat[]
}

export default function InboxClient({ userId, userRole, initialChats }: Props) {
  const [chats, setChats] = useState<Chat[]>(initialChats)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [isMobileWindowOpen, setIsMobileWindowOpen] = useState(false)

  const supabase = createClient()

  // ── Realtime subscription: chats table ────────────────────────────────────
  // Handles: new chats from new customers, last_message_preview updates,
  // unread_count increments.
  useEffect(() => {
    const channel = (supabase as any)
      .channel('inbox-chats-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chats',
        },
        (payload: { eventType: string; new: Chat; old: { id: string } }) => {
          if (payload.eventType === 'INSERT') {
            // New customer started a chat — fetch with the phone_accounts join
            fetchAndPrependChat(payload.new.id)
          } else if (payload.eventType === 'UPDATE') {
            setChats((prev) => {
              const updated = prev.map((c) =>
                c.id === payload.new.id ? { ...c, ...payload.new } : c,
              )
              // Re-sort by last_message_at so the chat moves to the top
              return [...updated].sort((a, b) => {
                if (!a.last_message_at) return 1
                if (!b.last_message_at) return -1
                return (
                  new Date(b.last_message_at).getTime() -
                  new Date(a.last_message_at).getTime()
                )
              })
            })
          } else if (payload.eventType === 'DELETE') {
            setChats((prev) => prev.filter((c) => c.id !== payload.old.id))
          }
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch a single chat with the phone_accounts join (for INSERT events
  // where the Realtime payload doesn't include joined columns).
  const fetchAndPrependChat = useCallback(async (chatId: string) => {
    const { data } = await (supabase as any)
      .from('chats')
      .select(`
        id, customer_phone, contact_name, last_message_at,
        last_message_preview, unread_count, is_archived,
        phone_accounts ( id, phone_number, display_name )
      `)
      .eq('id', chatId)
      .single()

    if (data) {
      setChats((prev) => [data as Chat, ...prev.filter((c) => c.id !== chatId)])
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Select a chat ─────────────────────────────────────────────────────────
  const handleSelectChat = (chat: Chat) => {
    setActiveChatId(chat.id)
    setIsMobileWindowOpen(true)

    // Reset unread count in local state immediately (optimistic UI)
    setChats((prev) =>
      prev.map((c) => (c.id === chat.id ? { ...c, unread_count: 0 } : c)),
    )

    // Persist the reset in the DB (fire and forget)
    ;(supabase as any)
      .from('chats')
      .update({ unread_count: 0 })
      .eq('id', chat.id)
      .then()
  }

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null

  return (
    // Full-height flex container — fills the <main> of the app shell
    <div className="flex h-full w-full overflow-hidden" dir="rtl">
      {/* ── Left Pane: Chat List ──────────────────────────────────────────── */}
      <div
        className={`
          flex h-full w-full flex-col border-e border-line bg-surface
          md:w-80 md:shrink-0 lg:w-96
          ${isMobileWindowOpen ? 'hidden md:flex' : 'flex'}
        `}
      >
        <ChatList
          chats={chats}
          activeChatId={activeChatId}
          onSelect={handleSelectChat}
        />
      </div>

      {/* ── Right Pane: Chat Window ───────────────────────────────────────── */}
      <div
        className={`
          flex h-full flex-1 flex-col bg-canvas
          ${isMobileWindowOpen ? 'flex' : 'hidden md:flex'}
        `}
      >
        {activeChat ? (
          <ChatWindow
            key={activeChat.id}       // Re-mount fully on chat change
            chat={activeChat}
            userId={userId}
            userRole={userRole}
            onBack={() => setIsMobileWindowOpen(false)}
          />
        ) : (
          <EmptyState />
        )}
      </div>
    </div>
  )
}

// ─── Empty state when no chat is selected ─────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-zinc-500">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-surface ring-1 ring-line">
        <MessageSquare size={36} strokeWidth={1} className="text-zinc-400" />
      </div>
      <div className="text-center">
        <p className="text-sm font-semibold text-ink">اختر محادثة للبدء</p>
        <p className="mt-1 text-xs text-muted">
          اختر محادثة من القائمة لعرض رسائلها
        </p>
      </div>
    </div>
  )
}
