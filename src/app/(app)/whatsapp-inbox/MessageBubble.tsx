'use client'

import { useSignedMediaUrl } from '@/lib/whatsapp/useSignedMediaUrl'
import { useState } from 'react'
import { Check, CheckCheck, Clock, FileText, AlertTriangle } from 'lucide-react'
import type { Message, MsgContentType } from './types'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  MessageBubble
//
//  Displays a single message in the chat window.
//
//  ALIGNMENT CONVENTION (the messages container has dir="ltr"):
//    Agent    → justify-end   → bubble appears on the RIGHT (your own messages)
//    Customer → justify-start → bubble appears on the LEFT  (incoming messages)
//
//  Inner bubble text keeps dir="rtl" so Arabic reads right-to-left inside.
//
//  CONTENT RENDERING (driven by content_type — the canonical DB enum):
//    text     → plain text body
//    image    → <img> with lazy loading + caption
//    audio    → <audio controls>
//    video    → <video controls> + caption
//    document → styled download link with FileText icon
//    sticker  → rendered as image (stickers are WebP)
//    *        → generic [مرفق] fallback or text_body if present
// ─────────────────────────────────────────────────────────────────────────────

interface Props {
  message: Message
  contactName?: string | null
}

// ─────────────────────────────────────────────────────────────────────────────
//  Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** Shown whenever media_url is null or empty — backend upload likely failed. */
function MediaUnavailable() {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-zinc-100 px-3 py-2.5 text-xs font-medium text-red-700">
      <AlertTriangle size={13} className="shrink-0" />
      <span>الوسائط غير متاحة</span>
    </div>
  )
}

/** Caption line rendered below image / video. */
function Caption({ text }: { text: string }) {
  return (
    <p
      className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed opacity-80"
      style={{ wordBreak: 'break-word' }}
    >
      {text}
    </p>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  MediaContent — renders the correct element per content_type
// ─────────────────────────────────────────────────────────────────────────────

interface MediaContentProps {
  contentType: MsgContentType
  mediaUrl: string | null
  mediaCaption: string | null
  textBody: string | null
  isAgent: boolean
}

function MediaContent({
  contentType,
  mediaUrl: storedMediaUrl,
  mediaCaption,
  textBody,
  isAgent,
}: MediaContentProps) {
  const [imgLoaded, setImgLoaded] = useState(false)
  const [imgError, setImgError] = useState(false)
  // Private bucket: stored references are turned into short-lived signed URLs.
  const { url: mediaUrl, loading: mediaLoading } = useSignedMediaUrl(storedMediaUrl)

  if (storedMediaUrl && mediaLoading) {
    return (
      <div className="flex h-24 w-full animate-pulse items-center justify-center rounded-xl bg-zinc-100">
        <span className="text-xs text-muted">جاري التحميل…</span>
      </div>
    )
  }

  // Guard: no URL → always show unavailable
  if (!mediaUrl) {
    return <MediaUnavailable />
  }

  // ── image / sticker ────────────────────────────────────────────────────────
  if (contentType === 'image' || contentType === 'sticker') {
    return (
      <div className="overflow-hidden rounded-xl">
        {/* Skeleton shown while image loads */}
        {!imgLoaded && !imgError && (
          <div className="flex h-40 w-full animate-pulse items-center justify-center rounded-xl bg-zinc-100">
            <span className="text-xs text-muted">جاري التحميل…</span>
          </div>
        )}

        {imgError ? (
          <MediaUnavailable />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaUrl}
            alt={mediaCaption ?? 'مرفق صورة'}
            className={`max-h-72 w-full rounded-xl object-cover transition-opacity duration-300 ${
              imgLoaded ? 'opacity-100' : 'opacity-0 absolute'
            }`}
            loading="lazy"
            onLoad={() => setImgLoaded(true)}
            onError={() => { setImgError(true); setImgLoaded(true) }}
          />
        )}

        {mediaCaption && imgLoaded && !imgError && (
          <Caption text={mediaCaption} />
        )}
      </div>
    )
  }

  // ── audio ──────────────────────────────────────────────────────────────────
  if (contentType === 'audio') {
    return (
      <div className="px-1 py-1">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <audio
          controls
          src={mediaUrl}
          className="h-9 max-w-[220px]"
          style={{ colorScheme: 'dark' }}
        />
      </div>
    )
  }

  // ── video ──────────────────────────────────────────────────────────────────
  if (contentType === 'video') {
    return (
      <div className="overflow-hidden rounded-xl">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          controls
          src={mediaUrl}
          className="max-h-72 w-full rounded-xl bg-black"
        />
        {mediaCaption && <Caption text={mediaCaption} />}
      </div>
    )
  }

  // ── document ───────────────────────────────────────────────────────────────
  if (contentType === 'document') {
    const label = textBody ?? mediaCaption ?? 'مستند'
    return (
      <a
        href={mediaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`
          flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-medium
          ring-1 transition-opacity hover:opacity-80
          ${
            isAgent
              ? 'bg-surface/60 text-ink ring-line'
              : 'bg-surface/10 text-ink ring-line'
          }
        `}
      >
        <FileText size={16} className="shrink-0" />
        <span className="truncate max-w-[160px]">{label}</span>
      </a>
    )
  }

  // ── fallback for all other types (location, contact_card, etc.) ────────────
  return (
    <div className="flex items-center justify-center rounded-lg bg-zinc-100 px-3 py-2.5 text-xs font-semibold">
      [مرفق]
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  DeliveryIcon — tick icons for outbound message status
// ─────────────────────────────────────────────────────────────────────────────

function DeliveryIcon({ status }: { status: Message['delivery_status'] }) {
  if (status === 'pending')   return <Clock     size={11} className="text-zinc-500" />
  if (status === 'sent')      return <Check     size={13} className="text-muted" />
  if (status === 'delivered') return <CheckCheck size={13} className="text-muted" />
  if (status === 'read')      return <CheckCheck size={13} className="text-primary-ink" />
  if (status === 'failed')    return <span className="text-red-600" title="فشل الإرسال">!</span>
  return null
}

// ─────────────────────────────────────────────────────────────────────────────
//  MEDIA_TYPES — content types that have a dedicated media renderer
// ─────────────────────────────────────────────────────────────────────────────
const MEDIA_CONTENT_TYPES = new Set<MsgContentType>([
  'image', 'audio', 'video', 'document', 'sticker',
  'location', 'contact_card',
])

// ─────────────────────────────────────────────────────────────────────────────
//  MessageBubble — main export
// ─────────────────────────────────────────────────────────────────────────────

export default function MessageBubble({ message, contactName }: Props) {
  const isAgent  = message.sender_type === 'agent'
  const isSystem = message.sender_type === 'system'

  const isMediaMessage = MEDIA_CONTENT_TYPES.has(message.content_type)
  const isTextMessage  = message.content_type === 'text' || !isMediaMessage

  // Time formatting (e.g. "10:30 م")
  const time = new Date(message.sent_at).toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
    hour: '2-digit',
    minute: '2-digit',
  })

  // ── System messages (e.g. "Chat closed") ────────────────────────────────────
  if (isSystem) {
    return (
      <div className="my-4 flex justify-center">
        <div className="rounded-xl bg-surface px-4 py-2 text-[11px] font-medium text-muted ring-1 ring-line">
          {message.text_body}
        </div>
      </div>
    )
  }

  // ── Agent / Customer messages ────────────────────────────────────────────────
  return (
    <div className={`flex w-full items-end gap-1 ${isAgent ? 'justify-end' : 'justify-start'}`}>

      {/* Bubble column: sender label + bubble */}
      <div
        className={`
          flex max-w-[85%] sm:max-w-[75%] md:max-w-[65%] lg:max-w-[50%]
          flex-col gap-1
          ${isAgent ? 'items-end' : 'items-start'}
        `}
      >
        {/* Sender label */}
        <span className="px-1 text-[10px] text-zinc-500">
          {isAgent ? 'الموظف' : (contactName ?? message.sender_type)}
        </span>

        {/* Bubble */}
        <div
          dir="rtl"
          className={`
            relative w-full px-3 py-2 text-sm shadow-sm
            ${
              isAgent
                ? 'rounded-2xl rounded-br-sm bg-zinc-100 text-ink'
                : 'rounded-2xl rounded-bl-sm bg-primary-solid text-white'
            }
          `}
        >
          {/* ── Media content ─────────────────────────────────────────────── */}
          {isMediaMessage && (
            <div className="mb-2">
              <MediaContent
                contentType={message.content_type}
                mediaUrl={message.media_url}
                mediaCaption={message.media_caption}
                textBody={message.text_body}
                isAgent={isAgent}
              />
            </div>
          )}

          {/* ── Text body (shown for text messages; also shown alongside media
                when text_body exists — e.g., a document with a note) ─────── */}
          {isTextMessage && message.text_body && (
            <p
              className="whitespace-pre-wrap break-words leading-relaxed"
              style={{ wordBreak: 'break-word' }}
            >
              {message.text_body}
            </p>
          )}

          {/* ── Metadata footer: timestamp + delivery tick ─────────────────── */}
          <div
            className={`
              mt-1 flex items-center justify-end gap-1.5 text-[9px] font-medium
              ${isAgent ? 'text-muted' : 'text-ink'}
            `}
          >
            <span dir="ltr">{time}</span>

            {isAgent && (
              <span className="flex shrink-0 items-center justify-center">
                <DeliveryIcon status={message.delivery_status} />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
