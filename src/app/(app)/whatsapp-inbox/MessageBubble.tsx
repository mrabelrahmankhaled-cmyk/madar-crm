'use client'

import { useState } from 'react'
import { AlertTriangle, Check, CheckCheck, Clock, FileText, MapPin, User } from 'lucide-react'
import { useSignedMediaUrl } from '@/lib/whatsapp/useSignedMediaUrl'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'
import type { Message, MsgDeliveryStatus } from './types'

const STATUS: Record<MsgDeliveryStatus, { label: string; icon: React.ReactNode }> = {
  pending: { label: 'قيد الإرسال', icon: <Clock size={13} /> },
  sent: { label: 'أُرسلت', icon: <Check size={13} /> },
  delivered: { label: 'وصلت', icon: <CheckCheck size={13} /> },
  read: { label: 'قُرئت', icon: <CheckCheck size={13} className="text-sky-500" /> },
  failed: { label: 'فشل الإرسال', icon: <AlertTriangle size={13} className="text-red-600" /> },
}

function time(iso: string) {
  return new Date(iso).toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: APP_TIME_ZONE })
}

function Media({ m }: { m: Message }) {
  const { url, loading } = useSignedMediaUrl(m.media_url)
  const [broken, setBroken] = useState(false)
  const note = m.error_details?.media_error as string | undefined
  if (!m.media_url) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-red-700">
        <AlertTriangle size={13} className="shrink-0" />{note ?? 'الوسائط غير متاحة'}
      </div>
    )
  }
  if (loading) return <div className="h-24 w-56 animate-pulse rounded-xl bg-zinc-100" aria-label="جاري تحميل الوسائط" />
  if (!url || broken) return <div className="rounded-lg bg-zinc-100 px-3 py-2 text-xs text-red-700">تعذّر عرض الملف</div>
  switch (m.content_type) {
    case 'image':
    case 'sticker':
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={url} alt={m.media_caption ?? 'صورة'} onError={() => setBroken(true)} className={`${m.content_type === 'sticker' ? 'h-32 w-32 object-contain' : 'max-h-72 w-full rounded-xl object-cover'}`} />
    case 'video':
      return <video src={url} controls preload="metadata" className="max-h-72 w-full rounded-xl" />
    case 'audio':
      return <audio src={url} controls preload="metadata" className="w-64 max-w-full" />
    default:
      return (
        <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-sm underline-offset-2 hover:underline">
          <FileText size={16} />{(m.metadata?.filename as string) || 'مستند'}
        </a>
      )
  }
}

function Body({ m }: { m: Message }) {
  switch (m.content_type) {
    case 'image': case 'video': case 'audio': case 'document': case 'sticker':
      return (
        <>
          <Media m={m} />
          {m.media_caption && <p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{m.media_caption}</p>}
        </>
      )
    case 'location': {
      const loc = m.metadata?.location ?? {}
      const href = loc.latitude != null ? `https://maps.google.com/?q=${loc.latitude},${loc.longitude}` : null
      return (
        <div className="flex items-start gap-2 text-sm">
          <MapPin size={16} className="mt-0.5 shrink-0" />
          <span>
            {m.text_body || 'موقع'}
            {href && <a href={href} target="_blank" rel="noopener noreferrer" className="block text-xs underline">فتح الخريطة</a>}
          </span>
        </div>
      )
    }
    case 'contact_card':
      return <div className="flex items-center gap-2 text-sm"><User size={16} />{m.text_body || 'جهة اتصال'}</div>
    case 'reaction':
      return <div className="text-2xl leading-none">{m.text_body || '—'}</div>
    case 'template':
      return (
        <div>
          <div className="mb-1 text-[11px] font-semibold opacity-70">قالب: {m.template_name}</div>
          <p className="whitespace-pre-wrap break-words text-sm">{m.text_body}</p>
        </div>
      )
    case 'unsupported':
      return <p className="text-sm italic opacity-80">{m.text_body || 'رسالة غير مدعومة'}</p>
    default:
      return <p className="whitespace-pre-wrap break-words text-sm">{m.text_body}</p>
  }
}

export default function MessageBubble({ m, members }: { m: Message; members: Record<string, string> }) {
  const mine = m.sender_type !== 'customer'
  const status = m.delivery_status ? STATUS[m.delivery_status] : null
  const failure = m.delivery_status === 'failed'
    ? (m.error_details?.message as string) || (m.error_details?.title as string) || 'رفضت ميتا الرسالة'
    : null
  const author = m.sent_by_user_id ? members[m.sent_by_user_id] ?? 'موظف' : null

  return (
    <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`} data-message-id={m.id} data-status={m.delivery_status ?? ''}>
      <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 shadow-sm ${mine ? 'rounded-ss-md bg-emerald-50 text-ink ring-1 ring-emerald-600/15' : 'rounded-se-md bg-surface text-ink ring-1 ring-line'}`}>
        {mine && author && <div className="mb-1 text-[11px] font-semibold text-emerald-800">ردّ بواسطة: {author}</div>}
        <Body m={m} />
        <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-muted">
          <span>{time(m.sent_at)}</span>
          {mine && status && <span title={status.label} aria-label={status.label} className="inline-flex items-center">{status.icon}</span>}
        </div>
        {failure && <p role="alert" className="mt-1 rounded-lg bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-700">{failure}</p>}
      </div>
    </div>
  )
}
