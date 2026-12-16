import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { signWorkspaceFile } from '@/lib/supabase/tenant'
import { loadChatForUser, loadSendingAccount } from '@/lib/whatsapp/chatAccess'
import { classifyOutboundMedia, WHATSAPP_MEDIA_BUCKET } from '@/lib/whatsapp/media'
import { sendCloudMessage } from '@/lib/whatsapp/send'
import { buildTemplateComponents, missingParams, renderTemplate } from '@/lib/whatsapp/templates'
import { approvedTemplates } from '@/lib/whatsapp/templatesServer'
import { serviceWindow } from '@/lib/whatsapp/window'

/**
 * POST /api/whatsapp/send: send a WhatsApp message from the inbox.
 *  1. The chat is read through the user's RLS client (scope) and the user needs
 *     reply_whatsapp_chats (or WhatsApp admin).
 *  2. Text / media only inside the 24-hour window; templates any time.
 *  3. The message is stored as "pending" with sent_by_user_id BEFORE Meta is
 *     called, then marked sent (wamid) or failed (Meta's reason).
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const body = z.object({
  chat_id: z.string().uuid(),
  force: z.boolean().optional(),
  kind: z.enum(['text', 'media', 'template']),
  text: z.string().max(4096).optional(),
  media: z.object({
    path: z.string().min(10).max(500),
    mime: z.string().max(120),
    filename: z.string().max(240).optional(),
    caption: z.string().max(1024).optional(),
    size: z.number().int().nonnegative().optional(),
  }).optional(),
  template: z.object({
    name: z.string().min(1).max(512),
    language: z.string().min(2).max(15),
    header: z.array(z.string().max(1024)).max(10).default([]),
    body: z.array(z.string().max(1024)).max(30).default([]),
  }).optional(),
})

const fail = (status: number, error: string, code?: string, extra?: Record<string, unknown>) =>
  NextResponse.json({ error, code, ...extra }, { status })

export async function POST(request: NextRequest) {
  let input: z.infer<typeof body>
  try {
    input = body.parse(await request.json())
  } catch {
    return fail(400, 'طلب غير صالح.')
  }

  const access = await loadChatForUser(input.chat_id, 'reply')
  if (!access.ok) return fail(access.status, access.error, access.code)
  const { ctx, chat } = access
  const admin = ctx.admin as any

  // Another agent is handling this chat: ask before replying over them.
  if (chat.assigned_to && chat.assigned_to !== ctx.user.id && !input.force) {
    const { data: who } = await admin.from('profiles').select('full_name').eq('id', chat.assigned_to).maybeSingle()
    return fail(409, `يتولى ${who?.full_name ?? 'موظف آخر'} هذه المحادثة. هل تريد الإرسال على أي حال؟`, 'ASSIGNED_TO_OTHER', { assignee: who?.full_name ?? null })
  }

  // Free-form messages only inside the 24-hour customer service window.
  const win = serviceWindow(chat.last_inbound_at)
  if (input.kind !== 'template' && !win.open) {
    return fail(422, win.reason === 'expired'
      ? 'انتهت نافذة الـ 24 ساعة. لا يمكن إرسال رسالة حرة: اختر قالبًا معتمدًا.'
      : 'لم يراسلك العميل بعد. ابدأ المحادثة بقالب معتمد.', 'WINDOW_CLOSED')
  }

  const acc = await loadSendingAccount(admin, chat.phone_account_id)
  if (!acc.ok) return fail(409, acc.error, 'ACCOUNT_UNAVAILABLE')

  // ── Build the Cloud API message and what we store ───────────────────────
  let message: Record<string, unknown>
  let row: { content_type: string; text: string | null; caption: string | null; media_url: string | null; media_mime: string | null; media_size: number | null; template_name: string | null; metadata: Record<string, unknown>; preview: string }

  if (input.kind === 'text') {
    const text = (input.text ?? '').trim()
    if (!text) return fail(400, 'اكتب نص الرسالة.')
    message = { type: 'text', text: { body: text, preview_url: /https?:\/\//.test(text) } }
    row = { content_type: 'text', text, caption: null, media_url: null, media_mime: null, media_size: null, template_name: null, metadata: {}, preview: text }
  } else if (input.kind === 'media') {
    const m = input.media
    if (!m) return fail(400, 'لا يوجد ملف.')
    const prefix = `${ctx.tenantId}/outbound/${chat.phone_account_id}/`
    if (!m.path.startsWith(prefix) || m.path.includes('..')) return fail(400, 'مسار الملف غير صالح.')
    const kind = classifyOutboundMedia(m.mime)
    if (!kind) return fail(400, 'نوع الملف غير مدعوم في واتساب.')
    if (m.size && m.size > kind.maxBytes) return fail(400, 'حجم الملف أكبر من المسموح في واتساب.')
    const link = await signWorkspaceFile(ctx.tenantId, WHATSAPP_MEDIA_BUCKET, m.path, 60 * 60)
    if (!link) return fail(400, 'الملف غير موجود في التخزين.')
    const caption = m.caption?.trim() || undefined
    const media: Record<string, unknown> = { link }
    if (caption && kind.kind !== 'audio') media.caption = caption
    if (kind.kind === 'document') media.filename = m.filename?.slice(0, 240) || 'document'
    message = { type: kind.kind, [kind.kind]: media }
    const label = kind.kind === 'image' ? '📷 صورة' : kind.kind === 'video' ? '🎥 فيديو' : kind.kind === 'audio' ? '🎵 ملف صوتي' : `📄 ${m.filename ?? 'مستند'}`
    row = {
      content_type: kind.kind, text: null, caption: caption ?? null, media_url: m.path, media_mime: m.mime, media_size: m.size ?? null,
      template_name: null, metadata: { filename: m.filename ?? null }, preview: caption ? `${label}: ${caption}` : label,
    }
  } else {
    const t = input.template
    if (!t) return fail(400, 'اختر قالبًا.')
    const list = await approvedTemplates(chat.phone_account_id, acc.account.waba_id, acc.creds)
    if (!list.ok) return fail(502, list.error)
    const tpl = list.templates.find((x) => x.name === t.name && x.language === t.language)
    if (!tpl) return fail(400, 'القالب غير موجود أو لم يعد معتمدًا. حدّث قائمة القوالب.', 'TEMPLATE_NOT_FOUND')
    if (tpl.unsupported) return fail(400, tpl.unsupported)
    const missing = missingParams(tpl, t.header, t.body)
    if (missing) return fail(400, missing)
    const components = buildTemplateComponents(tpl, t.header, t.body)
    message = { type: 'template', template: { name: tpl.name, language: { code: tpl.language }, ...(components.length ? { components } : {}) } }
    const rendered = renderTemplate(tpl, t.header, t.body)
    row = {
      content_type: 'template', text: rendered, caption: null, media_url: null, media_mime: null, media_size: null,
      template_name: tpl.name, metadata: { template: { name: tpl.name, language: tpl.language, header: t.header, body: t.body } }, preview: `📋 ${rendered}`,
    }
  }

  // ── 1. Pending row first ──────────────────────────────────────────────
  const { data: messageId, error: qErr } = await admin.rpc('wa_queue_outbound', {
    p_tenant: ctx.tenantId,
    p_chat: chat.id,
    p_user: ctx.user.id,
    p_content_type: row.content_type,
    p_text: row.text,
    p_caption: row.caption,
    p_media_url: row.media_url,
    p_media_mime: row.media_mime,
    p_media_size: row.media_size,
    p_template_name: row.template_name,
    p_metadata: row.metadata,
    p_preview: row.preview,
  })
  if (qErr || !messageId) return fail(500, 'تعذّر حفظ الرسالة. حاول مرة أخرى.')

  // ── 2. Meta ──────────────────────────────────────────────────────────
  const sent = await sendCloudMessage(acc.account.meta_phone_number_id, acc.creds, chat.customer_phone, message)
  if (!sent.ok) {
    await admin.from('messages').update({
      delivery_status: 'failed',
      delivery_status_at: new Date().toISOString(),
      error_details: { code: sent.error.code, title: sent.error.title, message: sent.error.messageAr, stage: 'send' },
    }).eq('id', messageId).eq('delivery_status', 'pending')
    return fail(502, sent.error.messageAr, 'META_REJECTED', { message_id: messageId, status: 'failed' })
  }

  // ── 3. wamid + any status that arrived first ─────────────────────────
  const { data: status } = await admin.rpc('wa_mark_sent', { p_tenant: ctx.tenantId, p_message: messageId, p_wamid: sent.wamid })
  return NextResponse.json({ message_id: messageId, status: status ?? 'sent' })
}
