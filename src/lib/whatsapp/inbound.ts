// Server-only: processing of a signed WhatsApp Cloud API webhook for ONE number.
// Every entry / change / message / status of the payload is handled; a message
// is stored once per Meta id (wamid) by public.wa_ingest_inbound_message.
import { createHash } from 'crypto'
import { downloadMetaMedia, type MediaDownload } from '@/lib/whatsapp/graph'

type ContentType =
  | 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker'
  | 'location' | 'contact_card' | 'reaction' | 'unsupported'

export type DescribedMessage = {
  wamid: string
  from: string
  sentAt: string
  contentType: ContentType
  text: string | null
  caption: string | null
  mimeType: string | null
  preview: string
  metadata: Record<string, unknown>
  replyTo: string | null
  media: { id: string; mimeType: string | null; filename: string | null } | null
}

export type InboundContext = {
  tenantId: string
  accountId: string
  metaPhoneNumberId: string
  /** Decrypted credentials (needed for media). */
  creds: { accessToken: string; appSecret: string } | null
  /** Tenant-scoped service client (createTenantAdminClient). */
  admin: any
  upload: (path: string, bytes: Uint8Array, contentType: string) => Promise<{ error: string | null }>
  download?: (mediaId: string, creds: { accessToken: string; appSecret: string }) => Promise<MediaDownload>
}

export type ProcessSummary = {
  messages: number
  inserted: number
  duplicates: number
  leadsCreated: number
  statuses: number
  statusesApplied: number
  mediaStored: number
  mediaFailed: number
  skipped: number
  errors: number
}

const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker'])

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr',
  'video/mp4': 'mp4', 'video/3gpp': '3gp',
  'application/pdf': 'pdf', 'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}

function str(v: unknown, max = 4096): string | null {
  return typeof v === 'string' && v.trim() ? v.slice(0, max) : null
}

function toIso(ts: unknown): string {
  const n = Number(ts)
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date().toISOString()
}

/** Maps one Meta message to what is stored (never throws on unknown types). */
export function describeMessage(m: any): DescribedMessage | null {
  const wamid = str(m?.id, 255)
  const from = str(m?.from, 32)
  if (!wamid || !from) return null
  const type = String(m?.type || 'unknown')
  const metadata: Record<string, unknown> = { type }
  if (m.referral) metadata.referral = m.referral // Click-to-WhatsApp ad
  if (m.context) metadata.context = { id: m.context.id ?? null, forwarded: !!m.context.forwarded, frequently_forwarded: !!m.context.frequently_forwarded }
  if (Array.isArray(m.errors)) metadata.errors = m.errors.slice(0, 5)

  const base = { wamid, from, sentAt: toIso(m.timestamp), metadata, replyTo: str(m?.context?.id, 255), media: null, mimeType: null, caption: null }

  if (type === 'text') {
    const body = str(m.text?.body) ?? ''
    return { ...base, contentType: 'text', text: body, preview: body }
  }

  if (MEDIA_TYPES.has(type)) {
    const obj = m[type] ?? {}
    const caption = str(obj.caption)
    const filename = str(obj.filename, 255)
    const mimeType = str(obj.mime_type, 255)
    const voice = type === 'audio' && !!obj.voice
    Object.assign(metadata, { media_id: str(obj.id, 255), sha256: str(obj.sha256, 128), filename, voice, animated: type === 'sticker' ? !!obj.animated : undefined })
    const label = type === 'image' ? '📷 صورة'
      : type === 'video' ? '🎥 فيديو'
      : type === 'audio' ? (voice ? '🎤 رسالة صوتية' : '🎵 ملف صوتي')
      : type === 'document' ? `📄 ${filename ?? 'مستند'}`
      : 'ملصق'
    return {
      ...base,
      contentType: type as ContentType,
      text: null,
      caption,
      mimeType,
      preview: caption ? `${label}: ${caption}` : label,
      media: str(obj.id, 255) ? { id: String(obj.id), mimeType, filename } : null,
    }
  }

  if (type === 'location') {
    const loc = m.location ?? {}
    metadata.location = { latitude: loc.latitude ?? null, longitude: loc.longitude ?? null, name: str(loc.name, 300), address: str(loc.address, 500), url: str(loc.url, 500) }
    const label = [str(loc.name, 300), str(loc.address, 500)].filter(Boolean).join(' - ')
    return { ...base, contentType: 'location', text: label || null, preview: label ? `📍 موقع: ${label}` : '📍 موقع' }
  }

  if (type === 'contacts') {
    const contacts = Array.isArray(m.contacts) ? m.contacts.slice(0, 10) : []
    metadata.contacts = contacts
    const names = contacts.map((c: any) => str(c?.name?.formatted_name, 200)).filter(Boolean).join('، ')
    return { ...base, contentType: 'contact_card', text: names || null, preview: names ? `👤 جهة اتصال: ${names}` : '👤 جهة اتصال' }
  }

  if (type === 'reaction') {
    const emoji = str(m.reaction?.emoji, 32)
    metadata.reaction = { emoji, message_id: str(m.reaction?.message_id, 255) }
    return {
      ...base,
      contentType: 'reaction',
      text: emoji,
      replyTo: str(m.reaction?.message_id, 255),
      preview: emoji ? `تفاعل ${emoji}` : 'أزال التفاعل',
    }
  }

  if (type === 'interactive' || type === 'button') {
    const it = m.interactive ?? {}
    const reply = it.button_reply ?? it.list_reply ?? it.nfm_reply ?? null
    metadata.interactive = type === 'button' ? m.button ?? null : it
    const label = type === 'button' ? str(m.button?.text) : str(reply?.title) ?? str(reply?.description)
    return { ...base, contentType: 'text', text: label, preview: label ?? 'ردّ تفاعلي' }
  }

  // order, system, request_welcome, unknown, unsupported, ...
  metadata.raw = (({ id, from: _f, timestamp, type: _t, ...rest }) => rest)(m)
  const label = type === 'system' ? 'رسالة نظام من واتساب' : `رسالة غير مدعومة (${type})`
  return { ...base, contentType: 'unsupported', text: label, preview: label }
}

/** Storage path of an inbound file: <tenant>/inbound/<account>/<yyyy-mm>/<hash(wamid)>.<ext> */
export function inboundMediaPath(tenantId: string, accountId: string, wamid: string, mimeType: string, filename: string | null, sentAt: string): string {
  const d = new Date(sentAt)
  const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  let ext = EXT_BY_MIME[mimeType.toLowerCase()]
  if (!ext && filename) {
    const e = (filename.split('.').pop() || '').toLowerCase()
    if (/^[a-z0-9]{1,8}$/.test(e)) ext = e
  }
  const key = createHash('sha256').update(wamid).digest('hex').slice(0, 32)
  return `${tenantId}/inbound/${accountId}/${ym}/${key}.${ext || 'bin'}`
}

const EMPTY = (): ProcessSummary => ({
  messages: 0, inserted: 0, duplicates: 0, leadsCreated: 0, statuses: 0, statusesApplied: 0,
  mediaStored: 0, mediaFailed: 0, skipped: 0, errors: 0,
})

/** Handles every message and status of a verified webhook payload. */
export async function processWebhook(body: any, ctx: InboundContext): Promise<ProcessSummary> {
  const out = EMPTY()
  if (body?.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) return out
  const download = ctx.download ?? downloadMetaMedia

  for (const entry of body.entry) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value
      if (change?.field !== 'messages' || !value) continue
      // A number's webhook only accepts events of that number.
      if (String(value.metadata?.phone_number_id ?? '') !== ctx.metaPhoneNumberId) {
        out.skipped += (value.messages?.length ?? 0) + (value.statuses?.length ?? 0)
        continue
      }
      const names = new Map<string, string>()
      for (const c of Array.isArray(value.contacts) ? value.contacts : []) {
        const n = str(c?.profile?.name, 120)
        if (c?.wa_id && n) names.set(String(c.wa_id), n)
      }

      for (const raw of Array.isArray(value.messages) ? value.messages : []) {
        out.messages++
        const msg = describeMessage(raw)
        if (!msg) {
          out.skipped++
          continue
        }
        const { data, error } = await ctx.admin.rpc('wa_ingest_inbound_message', {
          p_tenant: ctx.tenantId,
          p_account: ctx.accountId,
          p_wamid: msg.wamid,
          p_from: msg.from,
          p_contact_name: names.get(msg.from) ?? null,
          p_sent_at: msg.sentAt,
          p_content_type: msg.contentType,
          p_text: msg.text,
          p_caption: msg.caption,
          p_media_mime: msg.mimeType,
          p_metadata: msg.metadata,
          p_preview: msg.preview,
          p_reply_to_wamid: msg.replyTo,
        })
        const row = Array.isArray(data) ? data[0] : data
        if (error || !row) {
          out.errors++
          console.error(JSON.stringify({ scope: 'wa_webhook', event: 'ingest_failed', account: ctx.accountId, code: error?.code, message: error?.message }))
          continue
        }
        if (row.inserted) out.inserted++
        else out.duplicates++
        if (row.lead_created) out.leadsCreated++

        // Media: download once (also retried when an earlier attempt failed before storing it).
        if (msg.media && !row.media_url) {
          const result = ctx.creds
            ? await download(msg.media.id, ctx.creds)
            : ({ ok: false, reason: 'meta', message: 'بيانات الربط غير متاحة.' } as MediaDownload)
          if (result.ok) {
            const path = inboundMediaPath(ctx.tenantId, ctx.accountId, msg.wamid, result.mimeType, msg.media.filename, msg.sentAt)
            const up = await ctx.upload(path, result.bytes, result.mimeType)
            if (!up.error) {
              await ctx.admin.from('messages').update({
                media_url: path, media_mime_type: result.mimeType, media_size_bytes: result.bytes.byteLength, error_details: null,
              }).eq('id', row.message_id)
              out.mediaStored++
              continue
            }
            await ctx.admin.from('messages').update({ error_details: { media_error: 'تعذّر حفظ الملف في التخزين.', reason: 'storage' } }).eq('id', row.message_id)
          } else {
            await ctx.admin.from('messages').update({ error_details: { media_error: result.message, reason: result.reason } }).eq('id', row.message_id)
          }
          out.mediaFailed++
        }
      }

      for (const s of Array.isArray(value.statuses) ? value.statuses : []) {
        out.statuses++
        const wamid = str(s?.id, 255)
        const status = str(s?.status, 32)
        if (!wamid || !status) {
          out.skipped++
          continue
        }
        const err = Array.isArray(s.errors) && s.errors[0]
          ? { code: s.errors[0].code ?? null, title: str(s.errors[0].title, 300), message: str(s.errors[0].message, 500), details: str(s.errors[0].error_data?.details, 1000) }
          : null
        const { data, error } = await ctx.admin.rpc('wa_apply_status', {
          p_tenant: ctx.tenantId, p_wamid: wamid, p_status: status, p_at: toIso(s.timestamp), p_error: err,
        })
        if (error) {
          out.errors++
          console.error(JSON.stringify({ scope: 'wa_webhook', event: 'status_failed', account: ctx.accountId, code: error?.code, message: error?.message }))
        } else if (data === true) out.statusesApplied++
      }
    }
  }
  return out
}

