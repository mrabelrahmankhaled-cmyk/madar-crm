// Server-only: who may see / answer a WhatsApp chat.
//  * A chat is visible when the user's RLS client can read it (chats_select_scoped:
//    WhatsApp admin, company-wide view, or lead owner / assignee in scope).
//  * Replying also needs reply_whatsapp_chats (or WhatsApp admin).
import { getTenantAdmin, TenantAccessError } from '@/lib/supabase/tenant'
import { decryptCredential } from '@/lib/whatsapp/credentials'
import { ADDON_DISABLED_MESSAGE, getWhatsAppAddon } from '@/lib/whatsapp/addon'

export type WaPerms = { waAdmin: boolean; view: boolean; reply: boolean; addClients: boolean }

export type ChatRow = {
  id: string
  tenant_id: string
  phone_account_id: string
  customer_phone: string
  contact_name: string | null
  lead_id: string | null
  assigned_to: string | null
  assigned_at: string | null
  last_inbound_at: string | null
}

export const CHAT_COLUMNS = 'id, tenant_id, phone_account_id, customer_phone, contact_name, lead_id, assigned_to, assigned_at, last_inbound_at'

export async function waPermissions(supabase: any): Promise<WaPerms> {
  const { data } = await supabase.rpc('get_session_context')
  const perms = new Set<string>(Array.isArray(data?.permissions) ? data.permissions.map(String) : [])
  const waAdmin = data?.profile?.role === 'ADMIN' || perms.has('manage_whatsapp')
  return {
    waAdmin,
    view: waAdmin || perms.has('view_whatsapp_chats'),
    reply: waAdmin || perms.has('reply_whatsapp_chats'),
    addClients: perms.has('add_clients'),
  }
}

export type ChatAccess =
  | { ok: true; ctx: Awaited<ReturnType<typeof getTenantAdmin>>; chat: ChatRow; perms: WaPerms }
  | { ok: false; status: number; error: string; code?: string }

/** Loads a chat through the user's RLS client (so scope is enforced by the database). */
export async function loadChatForUser(chatId: string, need: 'view' | 'reply'): Promise<ChatAccess> {
  if (!/^[0-9a-f-]{36}$/i.test(chatId || '')) return { ok: false, status: 404, error: 'المحادثة غير موجودة.' }
  let ctx
  try {
    ctx = await getTenantAdmin()
  } catch (e) {
    if (e instanceof TenantAccessError) return { ok: false, status: 401, error: 'سجّل الدخول أولًا.' }
    throw e
  }
  const [perms, addon] = await Promise.all([waPermissions(ctx.supabase), getWhatsAppAddon(ctx.admin, ctx.tenantId)])
  // Paid add-on off: every inbox action (send, templates, convert, ...) is refused.
  if (!addon.enabled) return { ok: false, status: 403, error: ADDON_DISABLED_MESSAGE, code: 'ADDON_DISABLED' }
  if (!perms.view && !perms.waAdmin) return { ok: false, status: 403, error: 'ليس لديك صلاحية مشاهدة محادثات واتساب.' }
  const { data: chat } = await (ctx.supabase as any).from('chats').select(CHAT_COLUMNS).eq('id', chatId).maybeSingle()
  if (!chat) return { ok: false, status: 404, error: 'المحادثة غير موجودة أو خارج نطاقك.' }
  if (need === 'reply' && !perms.reply) return { ok: false, status: 403, error: 'ليس لديك صلاحية الرد على محادثات واتساب.' }
  return { ok: true, ctx, chat: chat as ChatRow, perms }
}

/** The chat's number with decrypted credentials (service role). */
export async function loadSendingAccount(admin: any, accountId: string): Promise<
  | { ok: true; account: { id: string; meta_phone_number_id: string; waba_id: string; status: string }; creds: { accessToken: string; appSecret: string } }
  | { ok: false; error: string }
> {
  const { data: account } = await admin
    .from('phone_accounts')
    .select('id, meta_phone_number_id, waba_id, status, is_deleted')
    .eq('id', accountId)
    .maybeSingle()
  if (!account || account.is_deleted || !account.meta_phone_number_id) return { ok: false, error: 'رقم واتساب هذه المحادثة لم يعد مربوطًا.' }
  if (account.status !== 'active') return { ok: false, error: 'رقم واتساب غير مفعّل. اختبره وفعّله من إعدادات أرقام واتساب.' }
  const { data: cred } = await admin
    .from('phone_account_credentials')
    .select('access_token_enc, app_secret_enc')
    .eq('phone_account_id', accountId)
    .maybeSingle()
  if (!cred?.access_token_enc || !cred?.app_secret_enc) return { ok: false, error: 'بيانات ربط الرقم غير مكتملة.' }
  try {
    return {
      ok: true,
      account,
      creds: {
        accessToken: decryptCredential(cred.access_token_enc, accountId, 'access_token'),
        appSecret: decryptCredential(cred.app_secret_enc, accountId, 'app_secret'),
      },
    }
  } catch {
    return { ok: false, error: 'تعذّر قراءة بيانات ربط الرقم. أعد إدخالها من إعدادات أرقام واتساب.' }
  }
}
