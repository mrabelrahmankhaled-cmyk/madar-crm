'use server'

// WhatsApp inbox actions. Every action reads the chat through the user's RLS
// client first (scope), then writes with the tenant-scoped service client.
import { loadChatForUser, loadSendingAccount } from '@/lib/whatsapp/chatAccess'
import { buildLeadSearchOrFilter } from '@/lib/search/leadSearch'
import { approvedTemplates } from '@/lib/whatsapp/templatesServer'
import type { TemplateView } from '@/lib/whatsapp/templates'

type Result<T = undefined> = { success: true; data: T } | { success: false; error: string; code?: string; data?: any }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Opening a chat clears its unread counter. */
export async function markChatRead(chatId: string): Promise<Result> {
  const a = await loadChatForUser(chatId, 'view')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  await (a.ctx.admin as any).from('chats').update({ unread_count: 0 }).eq('id', chatId)
  return { success: true, data: undefined }
}

/** "تولّي المحادثة": the current user handles the chat (or releases it). */
export async function setChatAssignment(chatId: string, take: boolean): Promise<Result<{ assigned_to: string | null; previous: string | null }>> {
  const a = await loadChatForUser(chatId, 'reply')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  const { ctx, chat } = a
  const admin = ctx.admin as any
  if (!take && chat.assigned_to && chat.assigned_to !== ctx.user.id && !a.perms.waAdmin) {
    return { success: false, error: 'لا يمكنك إلغاء تولّي محادثة يتولاها موظف آخر. يمكنك توليها بنفسك.' }
  }
  let previous: string | null = null
  if (take && chat.assigned_to && chat.assigned_to !== ctx.user.id) {
    const { data } = await admin.from('profiles').select('full_name').eq('id', chat.assigned_to).maybeSingle()
    previous = data?.full_name ?? null
  }
  const assigned_to = take ? ctx.user.id : null
  const { error } = await admin.from('chats').update({ assigned_to, assigned_at: take ? new Date().toISOString() : null }).eq('id', chatId)
  if (error) return { success: false, error: 'تعذّر تحديث المحادثة.' }
  return { success: true, data: { assigned_to, previous } }
}

/** "تحويل لعميل": creates a lead from the chat (needs add_clients) and links it. */
export async function convertChatToLead(chatId: string): Promise<Result<{ lead_id: string; lead_name: string }>> {
  const a = await loadChatForUser(chatId, 'view')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  const { ctx, chat, perms } = a
  if (!perms.addClients) return { success: false, error: 'ليس لديك صلاحية إضافة عملاء جدد.' }
  if (chat.lead_id) return { success: false, error: 'المحادثة مربوطة بعميل بالفعل.' }
  const admin = ctx.admin as any
  const phone = chat.customer_phone.replace(/\D/g, '')
  const name = (chat.contact_name || '').trim().slice(0, 120) || `+${phone}`

  const { data: lead, error } = await admin
    .from('leads')
    .insert({ owner_id: ctx.user.id, lead_name: name, unified_phone: phone, lead_source: 'WhatsApp' })
    .select('id, lead_name')
    .single()
  if (error) {
    if (error.code === '23505') {
      const { data: existing } = await (ctx.supabase as any).from('leads').select('id, lead_name, deleted_at').eq('unified_phone', phone).maybeSingle()
      if (existing && !existing.deleted_at) {
        return { success: false, code: 'LEAD_EXISTS', error: `يوجد عميل بهذا الرقم بالفعل: ${existing.lead_name}. يمكنك ربط المحادثة به.`, data: { lead_id: existing.id, lead_name: existing.lead_name } }
      }
      return { success: false, code: 'LEAD_EXISTS_HIDDEN', error: 'يوجد عميل بهذا الرقم خارج نطاقك أو في سلة المهملات.' }
    }
    return { success: false, error: 'تعذّر إنشاء العميل.' }
  }
  await admin.from('chats').update({ lead_id: lead.id }).eq('id', chatId)
  return { success: true, data: { lead_id: lead.id, lead_name: lead.lead_name } }
}

/** Links the chat to an existing lead the user can see. */
export async function linkChatToLead(chatId: string, leadId: string): Promise<Result<{ lead_id: string; lead_name: string }>> {
  if (!UUID_RE.test(leadId || '')) return { success: false, error: 'العميل غير موجود.' }
  const a = await loadChatForUser(chatId, 'reply')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  const { data: lead } = await (a.ctx.supabase as any).from('leads').select('id, lead_name, deleted_at').eq('id', leadId).maybeSingle()
  if (!lead || lead.deleted_at) return { success: false, error: 'العميل غير موجود أو خارج نطاقك.' }
  const { error } = await (a.ctx.admin as any).from('chats').update({ lead_id: lead.id }).eq('id', chatId)
  if (error) return { success: false, error: 'تعذّر ربط المحادثة.' }
  return { success: true, data: { lead_id: lead.id, lead_name: lead.lead_name } }
}

/** Leads (in the user's scope) to link a chat to; empty term = same phone number. */
export async function searchLeadsForChat(chatId: string, term: string): Promise<Result<{ id: string; lead_name: string; unified_phone: string }[]>> {
  const a = await loadChatForUser(chatId, 'view')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  const filter = buildLeadSearchOrFilter(term?.trim() ? term : a.chat.customer_phone.slice(-9))
  if (!filter) return { success: true, data: [] }
  const { data } = await (a.ctx.supabase as any)
    .from('leads')
    .select('id, lead_name, unified_phone')
    .is('deleted_at', null)
    .or(filter)
    .limit(8)
  return { success: true, data: (data ?? []) as any[] }
}

/** Approved templates of the chat's number (cached 10 minutes; refresh = reload from Meta). */
export async function listChatTemplates(chatId: string, refresh = false): Promise<Result<TemplateView[]>> {
  const a = await loadChatForUser(chatId, 'reply')
  if (!a.ok) return { success: false, error: a.error, code: a.code }
  const acc = await loadSendingAccount(a.ctx.admin, a.chat.phone_account_id)
  if (!acc.ok) return { success: false, error: acc.error }
  const r = await approvedTemplates(a.chat.phone_account_id, acc.account.waba_id, acc.creds, { refresh })
  return r.ok ? { success: true, data: r.templates } : { success: false, error: r.error }
}
