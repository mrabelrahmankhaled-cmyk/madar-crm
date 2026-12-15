'use client'

import { OUTGOING_MEDIA_URL_TTL_SECONDS, WHATSAPP_MEDIA_BUCKET, outboundMediaPath } from '@/lib/whatsapp/media'
import { useState, useEffect, useRef, useCallback } from 'react'
import {
  ArrowRight,
  Phone,
  Loader2,
  Send,
  Lock,
  AlertTriangle,
  CheckCheck,
  Check,
  Paperclip,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import MessageBubble from './MessageBubble'
import type { Chat, Message } from './types'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────────────────────────────────────

const WA_SERVICE_URL =
  process.env.NEXT_PUBLIC_WA_SERVICE_URL ?? 'http://localhost:3001'

const MESSAGES_PAGE_SIZE = 50

// ─────────────────────────────────────────────────────────────────────────────
//  ChatWindow
//
//  Right pane. Mounts fresh every time a new chat is selected (via `key` prop
//  on the parent). Responsibilities:
//    1. Fetch initial messages for the chat (paginated, ordered asc)
//    2. Realtime subscription on messages WHERE chat_id = <activeId>
//    3. Auto-scroll to bottom on new messages
//    4. Reply input → POST to whatsapp-service
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  chat: Chat
  userId: string
  userRole: string
  onBack: () => void
}

export default function ChatWindow({ chat, userId, userRole, onBack }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [sendError, setSendError] = useState<string | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const isAtBottomRef = useRef(true)

  const supabase = createClient()

  // 'monitor' role cannot reply
  const canReply = userRole !== 'monitor' && userRole !== 'MONITOR'

  // ── Fetch initial messages ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false

    const fetchMessages = async () => {
      setIsLoading(true)
      const { data } = await (supabase as any)
        .from('messages')
        .select(
          'id, chat_id, sender_type, content_type, text_body, media_url, media_caption, media_mime_type, delivery_status, sent_at, sent_by_user_id',
        )
        .eq('chat_id', chat.id)
        .order('sent_at', { ascending: true })
        .limit(MESSAGES_PAGE_SIZE)

      if (!cancelled) {
        setMessages((data as Message[]) ?? [])
        setIsLoading(false)
      }
    }

    fetchMessages()
    return () => { cancelled = true }
  }, [chat.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Realtime: new messages for this chat ───────────────────────────────────
  useEffect(() => {
    const channel = (supabase as any)
      .channel(`messages-chat-${chat.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `chat_id=eq.${chat.id}`,
        },
        (payload: { new: Message }) => {
          setMessages((prev) => {
            // Deduplicate by id (in case of optimistic local insert)
            if (prev.some((m) => m.id === payload.new.id)) return prev
            return [...prev, payload.new]
          })
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `chat_id=eq.${chat.id}`,
        },
        (payload: { new: Message }) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.new.id ? payload.new : m)),
          )
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [chat.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-scroll to bottom ──────────────────────────────────────────────────
  // Only auto-scrolls if the user is already near the bottom — avoids jumping
  // when they are scrolling up to read history.
  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'instant' })
  }, [])

  // On initial load: instant scroll to bottom
  useEffect(() => {
    if (!isLoading) scrollToBottom(false)
  }, [isLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  // On new message: smooth scroll (only if already near bottom)
  useEffect(() => {
    if (messages.length > 0 && isAtBottomRef.current) {
      scrollToBottom(true)
    }
  }, [messages.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // Track whether the user is near the bottom of the scroll container
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    isAtBottomRef.current = distanceFromBottom < 80
  }, [])

  // ── Send reply via whatsapp-service ───────────────────────────────────────
  const handleSend = useCallback(async (text: string, mediaUrl?: string, mediaType?: 'image' | 'audio') => {
    setSendError(null)

    try {
      // whatsapp-service authenticates the agent with their Supabase session token
      const { data: { session } } = await (supabase as any).auth.getSession()
      if (!session?.access_token) {
        setSendError('انتهت الجلسة. سجّل الدخول مرة أخرى.')
        return
      }

      const res = await fetch(`${WA_SERVICE_URL}/api/whatsapp/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          chat_id: chat.id,
          text,
          sent_by_user_id: userId,
          media_url: mediaUrl,
          content_type: mediaType,
        }),
      })

      const json = await res.json()

      if (!res.ok || !json.success) {
        const errMsg = json.error ?? json.errors?.join(', ') ?? 'فشل إرسال الرسالة. حاول مرة أخرى.'
        console.error('[SEND] HTTP error from whatsapp-service:', res.status, json)
        setSendError(errMsg)
      }
    } catch (err) {
      // Network-level failure (CORS, refused connection, timeout, etc.)
      console.error('[SEND] Network error reaching whatsapp-service at', WA_SERVICE_URL, err)
      setSendError('تعذّر الاتصال بخدمة واتساب. تأكد من أن الخادم يعمل.')
    }
  }, [chat.id, userId])

  // ── Group messages by date ─────────────────────────────────────────────────
  const grouped = groupMessagesByDate(messages)

  // ── Avatar initials ────────────────────────────────────────────────────────
  const avatarLabel = chat.contact_name ?? chat.customer_phone
  const avatarInitials = avatarLabel.startsWith('+')
    ? '#'
    : avatarLabel.split(' ').slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')

  return (
    <div className="flex h-full flex-col">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-3.5">
        {/* Back button (mobile only) */}
        <button
          onClick={onBack}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-zinc-50 hover:text-ink md:hidden"
        >
          <ArrowRight size={20} />
        </button>

        {/* Avatar */}
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-sm font-bold text-emerald-700 ring-1 ring-emerald-500/20">
          {avatarInitials}
        </div>

        {/* Name + number */}
        <div className="min-w-0 flex-1">
          {chat.contact_name ? (
            <p className="truncate text-sm font-semibold text-ink">
              {chat.contact_name}
            </p>
          ) : (
            <p className="truncate text-sm font-semibold text-ink" dir="ltr">
              {chat.customer_phone}
            </p>
          )}
          <p className="truncate text-[11px] text-zinc-500" dir="ltr">
            {chat.customer_phone}
          </p>
        </div>

        {/* Company number badge */}
        {chat.phone_accounts && (
          <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
            <Phone size={11} className="text-zinc-500" />
            <span className="text-[10px] text-zinc-500">
              {chat.phone_accounts.display_name}
            </span>
          </div>
        )}
      </div>

      {/* ── Messages area ─────────────────────────────────────────────────── */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        dir="ltr"
        className="flex-1 overflow-y-auto px-4 py-4 md:px-6"
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 0%, rgba(17,36,66,0.6) 0%, transparent 60%)',
        }}
      >
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 size={24} className="animate-spin text-primary-ink/60" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
            <p className="text-xs">لا توجد رسائل في هذه المحادثة بعد</p>
          </div>
        ) : (
          grouped.map(({ dateLabel, messages: dayMessages }) => (
            <div key={dateLabel}>
              {/* Date separator */}
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-zinc-50" />
                <span className="rounded-full bg-surface px-3 py-1 text-[10px] font-medium text-zinc-500 ring-1 ring-line">
                  {dateLabel}
                </span>
                <div className="h-px flex-1 bg-zinc-50" />
              </div>

              {/* Messages for this day */}
              <div className="space-y-1.5">
                {dayMessages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    contactName={chat.contact_name}
                  />
                ))}
              </div>
            </div>
          ))
        )}

        {/* Scroll anchor */}
        <div ref={messagesEndRef} className="h-1" />
      </div>

      {/* ── Send error banner ──────────────────────────────────────────────── */}
      {sendError && (
        <div className="flex shrink-0 items-center gap-2 border-t border-red-500/20 bg-red-500/10 px-4 py-2.5">
          <AlertTriangle size={14} className="shrink-0 text-red-700" />
          <p className="flex-1 text-xs text-red-700">{sendError}</p>
          <button
            onClick={() => setSendError(null)}
            className="text-xs text-red-700/60 hover:text-red-700"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Reply input ────────────────────────────────────────────────────── */}
      <ReplyInput
        chatId={chat.id}
        canReply={canReply}
        onSend={handleSend}
      />
    </div>
  )
}

// ─── Reply Input Component ────────────────────────────────────────────────────

function ReplyInput({
  chatId: _chatId,
  canReply,
  onSend,
}: {
  chatId: string
  canReply: boolean
  onSend: (text: string, mediaUrl?: string, mediaType?: 'image' | 'audio') => Promise<void>
}) {
  const [text, setText] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const supabase = createClient()

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = text.trim()
    if ((!trimmed && !fileInputRef.current?.files?.length) || isSending || isUploading || !canReply) return

    setIsSending(true)
    setText('')

    // Auto-resize reset
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }

    await onSend(trimmed)
    setIsSending(false)
    textareaRef.current?.focus()
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !canReply) return

    setIsUploading(true)
    try {
      // Determine media type based on mime
      const mime = file.type
      let mediaType: 'image' | 'audio' | undefined
      if (mime.startsWith('image/')) mediaType = 'image'
      else if (mime.startsWith('audio/')) mediaType = 'audio'
      else {
        alert('Unsupported file type')
        setIsUploading(false)
        return
      }

      // Private bucket, one folder per workspace (storage RLS enforces it).
      const { data: tenantId } = await (supabase as any).rpc('current_tenant_id')
      if (!tenantId) {
        alert('انتهت الجلسة أو أن حساب الشركة موقوف. سجّل الدخول مرة أخرى.')
        setIsUploading(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
        return
      }
      const storagePath = outboundMediaPath(String(tenantId), file.name)

      const { error: uploadError } = await supabase.storage
        .from(WHATSAPP_MEDIA_BUCKET)
        .upload(storagePath, file, { upsert: false, contentType: mime })

      if (uploadError) {
        console.error('File upload failed:', uploadError)
        alert('فشل رفع الملف. تأكد من اتصالك وحاول مرة أخرى.')
        setIsUploading(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
        return
      }

      // Meta downloads the file from this URL when the message is sent; the inbox
      // re-signs it from the path whenever it is displayed later.
      const { data: urlData, error: signError } = await supabase.storage
        .from(WHATSAPP_MEDIA_BUCKET)
        .createSignedUrl(storagePath, OUTGOING_MEDIA_URL_TTL_SECONDS)
      if (signError || !urlData?.signedUrl) {
        console.error('Signed URL failed:', signError)
        alert('تعذّر تجهيز الملف للإرسال. حاول مرة أخرى.')
        setIsUploading(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
        return
      }

      // Send the message immediately with the media
      const trimmed = text.trim()
      setText('')
      if (textareaRef.current) textareaRef.current.style.height = 'auto'
      
      setIsSending(true)
      await onSend(trimmed, urlData.signedUrl, mediaType)
    } catch (err) {
      console.error('Unexpected error during upload:', err)
      alert('حدث خطأ غير متوقع أثناء الرفع.')
    } finally {
      setIsUploading(false)
      setIsSending(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      textareaRef.current?.focus()
    }
  }

  // Send on Enter (not Shift+Enter)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  // Auto-resize textarea
  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }

  return (
    <div className="shrink-0 border-t border-line bg-surface px-4 py-3">
      {!canReply ? (
        // Monitor-only: show locked state
        <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-zinc-100 py-3">
          <Lock size={13} className="text-zinc-500" />
          <span className="text-xs text-zinc-500">
            وضع المراقبة — لا يمكن الرد على الرسائل
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder="اكتب رسالة أو أضف مرفقاً..."
            disabled={isSending || isUploading}
            rows={1}
            className="flex-1 resize-none rounded-xl border border-line bg-zinc-100 px-4 py-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/20 disabled:opacity-60"
            style={{ minHeight: '42px', maxHeight: '120px' }}
          />
          <input 
            type="file" 
            accept="image/*,audio/*" 
            className="hidden" 
            ref={fileInputRef}
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSending || isUploading}
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-muted hover:text-ink transition disabled:opacity-40"
            title="إرفاق ملف"
          >
            {isUploading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Paperclip size={18} />
            )}
          </button>
          <button
            type="submit"
            disabled={(!text.trim() && !fileInputRef.current?.files?.length) || isSending || isUploading}
            className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-primary-solid text-white shadow-sm transition hover:bg-primary-solid-hover disabled:opacity-40 disabled:shadow-none"
          >
            {isSending && !isUploading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Send size={16} />
            )}
          </button>
        </form>
      )}
      <p className="mt-1.5 text-center text-[10px] text-zinc-500">
        Enter للإرسال · Shift+Enter لسطر جديد
      </p>
    </div>
  )
}

// ─── Date grouping helper ──────────────────────────────────────────────────────

interface MessageGroup {
  dateLabel: string
  messages: Message[]
}

function groupMessagesByDate(messages: Message[]): MessageGroup[] {
  const groups: MessageGroup[] = []
  let currentGroup: MessageGroup | null = null

  for (const msg of messages) {
    const date = new Date(msg.sent_at)
    const label = formatDateLabel(date)

    if (!currentGroup || currentGroup.dateLabel !== label) {
      currentGroup = { dateLabel: label, messages: [] }
      groups.push(currentGroup)
    }

    currentGroup.messages.push(msg)
  }

  return groups
}

function formatDateLabel(date: Date): string {
  const now = new Date()
  const diffDays = Math.floor(
    (now.setHours(0, 0, 0, 0) - date.setHours(0, 0, 0, 0)) / 86_400_000,
  )
  if (diffDays === 0) return 'اليوم'
  if (diffDays === 1) return 'أمس'
  return new Date(date).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}
