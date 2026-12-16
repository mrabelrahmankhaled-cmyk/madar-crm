'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { markChatRead } from '@/app/actions/whatsappInbox'
import ChatList from './ChatList'
import ChatWindow from './ChatWindow'
import { CHAT_SELECT, type Chat, type InboxViewer } from './types'

const byRecent = (a: Chat, b: Chat) =>
  new Date(b.last_message_at ?? 0).getTime() - new Date(a.last_message_at ?? 0).getTime()

export default function InboxClient({ initialChats, viewer }: { initialChats: Chat[]; viewer: InboxViewer }) {
  const [chats, setChats] = useState<Chat[]>(initialChats)
  const [activeId, setActiveId] = useState<string | null>(null)
  const supabase = useMemo(() => createClient(), [])

  // Re-read one chat through RLS (joins included). Gone = moved out of scope.
  const refreshChat = useCallback(async (id: string) => {
    const { data } = await (supabase as any).from('chats').select(CHAT_SELECT).eq('id', id).maybeSingle()
    setChats((prev) => {
      const rest = prev.filter((c) => c.id !== id)
      if (!data || data.is_archived) return rest
      // Keep the open chat read while it is on screen.
      const row = data.id === activeId ? { ...data, unread_count: 0 } : data
      return [...rest, row as Chat].sort(byRecent)
    })
  }, [supabase, activeId])

  useEffect(() => {
    const channel = (supabase as any)
      .channel('wa-inbox-chats')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chats' }, (p: any) => {
        const id = p.new?.id ?? p.old?.id
        if (id) void refreshChat(id)
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [supabase, refreshChat])

  const select = (chat: Chat) => {
    setActiveId(chat.id)
    if (chat.unread_count > 0) {
      setChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unread_count: 0 } : c)))
      void markChatRead(chat.id)
    }
  }

  const active = chats.find((c) => c.id === activeId) ?? null

  return (
    <div className="flex h-full w-full overflow-hidden" dir="rtl">
      <div className={`h-full w-full flex-col border-e border-line bg-surface md:flex md:w-80 md:shrink-0 lg:w-96 ${active ? 'hidden' : 'flex'}`}>
        <ChatList chats={chats} activeChatId={activeId} onSelect={select} viewer={viewer} />
      </div>
      <div className={`h-full min-w-0 flex-1 flex-col bg-canvas ${active ? 'flex' : 'hidden md:flex'}`}>
        {active ? (
          <ChatWindow
            key={active.id}
            chat={active}
            viewer={viewer}
            onBack={() => setActiveId(null)}
            onChatChanged={(patch) => setChats((prev) => prev.map((c) => (c.id === active.id ? { ...c, ...patch } : c)))}
            onRefreshChat={() => refreshChat(active.id)}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-muted">
            <MessageSquare size={40} strokeWidth={1.25} />
            <p className="text-sm">اختر محادثة لعرض الرسائل</p>
          </div>
        )}
      </div>
    </div>
  )
}
