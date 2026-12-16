'use server'

// WhatsApp Cloud API numbers (self-serve): each workspace brings its own Meta
// app credentials. WhatsApp admins only (legacy ADMIN or manage_whatsapp).
// Secrets are encrypted before they reach the database and are never returned.
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getTenantAdmin, TenantAccessError } from '@/lib/supabase/tenant'
import {
  CredentialsKeyError,
  decryptCredential,
  encryptCredential,
  generateVerifyToken,
  isCredentialsKeyConfigured,
  maskCredential,
  maskSecretTail,
} from '@/lib/whatsapp/credentials'
import { activateNumber } from '@/lib/whatsapp/graph'
import { loadWhatsAppNumbers, webhookUrlFor, type WhatsAppNumberView } from '@/lib/whatsapp/numbers'
import { ADDON_DISABLED_MESSAGE, ADDON_LIMIT_MESSAGE, addonErrorMessage, getWhatsAppAddon } from '@/lib/whatsapp/addon'

type Result<T = undefined> =
  | { success: true; data: T }
  | { success: false; error: string; code?: string; fieldErrors?: Record<string, string> }

const NO_KEY = 'مفتاح تشفير بيانات واتساب غير مضبوط على الخادم (WA_CREDENTIALS_KEY). تواصل مع الدعم الفني.'
const FORBIDDEN = 'ليس لديك صلاحية إدارة أرقام واتساب.'
const NOT_FOUND = 'الرقم غير موجود.'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function requireWaAdmin() {
  let ctx
  try {
    ctx = await getTenantAdmin()
  } catch (e) {
    if (e instanceof TenantAccessError) return null
    throw e
  }
  const { data } = await (ctx.supabase as any).rpc('is_wa_super_admin')
  return data === true ? ctx : null
}

const digits = (label: string) =>
  z.string().trim().regex(/^\d{5,25}$/, `${label}: أرقام فقط (كما يظهر في Meta).`)

const tokenField = z.string().trim()
  .min(20, 'الـ Token قصير جدًا.')
  .max(2048, 'الـ Token طويل جدًا.')
  .regex(/^\S+$/, 'الـ Token لا يحتوي على مسافات.')

const secretField = z.string().trim().regex(/^[A-Za-z0-9]{16,128}$/, 'الـ App Secret غير صحيح (حروف وأرقام فقط).')

const saveSchema = z.object({
  id: z.string().regex(UUID_RE).optional(),
  display_name: z.string().trim().min(1, 'اكتب اسمًا للرقم.').max(80, 'الاسم طويل جدًا.'),
  phone_number_id: digits('Phone Number ID'),
  waba_id: digits('WABA ID'),
  // Empty on edit = keep the stored value.
  access_token: z.union([z.literal(''), tokenField]).optional(),
  app_secret: z.union([z.literal(''), secretField]).optional(),
  auto_create_lead: z.boolean().default(false),
  // Owner of auto-created leads ('' = automatic: the admin who connected the number).
  default_owner_id: z.union([z.literal(''), z.string().regex(UUID_RE)]).optional(),
})

export type SaveWhatsAppNumberInput = z.input<typeof saveSchema>

export async function listWhatsAppNumbers(): Promise<Result<WhatsAppNumberView[]>> {
  const ctx = await requireWaAdmin()
  if (!ctx) return { success: false, error: FORBIDDEN }
  return { success: true, data: await loadWhatsAppNumbers(ctx.admin) }
}

export async function saveWhatsAppNumber(input: SaveWhatsAppNumberInput): Promise<Result<{ id: string }>> {
  const ctx = await requireWaAdmin()
  if (!ctx) return { success: false, error: FORBIDDEN }
  if (!isCredentialsKeyConfigured()) return { success: false, error: NO_KEY }
  const addon = await getWhatsAppAddon(ctx.admin, ctx.tenantId)
  if (!addon.enabled) return { success: false, code: 'ADDON_DISABLED', error: ADDON_DISABLED_MESSAGE }
  if (!input?.id && addon.usedNumbers >= addon.maxNumbers) {
    return { success: false, code: 'NUMBER_LIMIT', error: ADDON_LIMIT_MESSAGE(addon.maxNumbers) }
  }

  const parsed = saveSchema.safeParse(input)
  // A new number needs both secrets (reported together with the other fields).
  const fieldErrors: Record<string, string> = {}
  if (!input?.id) {
    if (!String(input?.access_token ?? '').trim()) fieldErrors.access_token = 'الـ Permanent Token مطلوب.'
    if (!String(input?.app_secret ?? '').trim()) fieldErrors.app_secret = 'الـ App Secret مطلوب.'
  }
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? 'form')
      if (!fieldErrors[k]) fieldErrors[k] = issue.message
    }
  }
  if (!parsed.success || Object.keys(fieldErrors).length) {
    return { success: false, error: 'راجع الخانات المظللة.', fieldErrors }
  }
  const v = parsed.data
  const admin = ctx.admin as any
  const token = v.access_token || ''
  const secret = v.app_secret || ''
  const defaultOwner = v.default_owner_id || null
  if (defaultOwner) {
    const { data: member } = await admin.from('profiles').select('id').eq('id', defaultOwner).maybeSingle()
    if (!member) return { success: false, error: 'راجع الخانات المظللة.', fieldErrors: { default_owner_id: 'الموظف غير موجود في هذه الشركة.' } }
  }

  try {
    // ── New number ──────────────────────────────────────────────────────────
    if (!v.id) {
      const { data: row, error } = await admin
        .from('phone_accounts')
        .insert({
          display_name: v.display_name,
          meta_phone_number_id: v.phone_number_id,
          waba_id: v.waba_id,
          auto_create_lead: v.auto_create_lead,
          default_owner_id: defaultOwner,
          status: 'pending',
        })
        .select('id')
        .single()
      if (error || !row) {
        // The database re-checks the add-on and the limit (two tabs adding at once).
        const addonErr = addonErrorMessage(error, addon.maxNumbers)
        if (addonErr) return { success: false, code: 'NUMBER_LIMIT', error: addonErr }
        return { success: false, error: duplicateOr(error, 'تعذّر حفظ الرقم.') }
      }

      const { error: credErr } = await admin.from('phone_account_credentials').insert({
        phone_account_id: row.id,
        access_token_enc: encryptCredential(token, row.id, 'access_token'),
        access_token_hint: maskCredential(token),
        app_secret_enc: encryptCredential(secret, row.id, 'app_secret'),
        app_secret_hint: maskSecretTail(secret),
        verify_token_enc: encryptCredential(generateVerifyToken(), row.id, 'verify_token'),
        updated_by: ctx.user.id,
      })
      if (credErr) {
        await admin.from('phone_accounts').delete().eq('id', row.id)
        return { success: false, error: 'تعذّر حفظ بيانات الربط. حاول مرة أخرى.' }
      }
      revalidatePath('/settings/whatsapp')
      return { success: true, data: { id: row.id } }
    }

    // ── Existing number ─────────────────────────────────────────────────────
    const { data: current } = await admin
      .from('phone_accounts')
      .select('id, meta_phone_number_id, waba_id')
      .eq('id', v.id)
      .eq('is_deleted', false)
      .maybeSingle()
    if (!current) return { success: false, error: NOT_FOUND }

    const idsChanged = current.meta_phone_number_id !== v.phone_number_id || current.waba_id !== v.waba_id
    const credsChanged = !!token || !!secret
    const patch: Record<string, unknown> = {
      display_name: v.display_name,
      meta_phone_number_id: v.phone_number_id,
      waba_id: v.waba_id,
      auto_create_lead: v.auto_create_lead,
      default_owner_id: defaultOwner,
      updated_at: new Date().toISOString(),
    }
    if (idsChanged || credsChanged) {
      // Must be tested again before it is used.
      Object.assign(patch, { status: 'pending', last_error: null })
    }
    if (idsChanged) {
      Object.assign(patch, { webhook_subscribed: false, webhook_verified_at: null, phone_number: null, verified_name: null, quality_rating: null })
    }
    const { error } = await admin.from('phone_accounts').update(patch).eq('id', v.id)
    if (error) return { success: false, error: duplicateOr(error, 'تعذّر حفظ الرقم.') }

    if (credsChanged) {
      const credPatch: Record<string, unknown> = { updated_by: ctx.user.id, updated_at: new Date().toISOString() }
      if (token) Object.assign(credPatch, { access_token_enc: encryptCredential(token, v.id, 'access_token'), access_token_hint: maskCredential(token) })
      if (secret) Object.assign(credPatch, { app_secret_enc: encryptCredential(secret, v.id, 'app_secret'), app_secret_hint: maskSecretTail(secret) })
      const { error: credErr } = await admin.from('phone_account_credentials').update(credPatch).eq('phone_account_id', v.id)
      if (credErr) return { success: false, error: 'تعذّر تحديث بيانات الربط.' }
    }
    revalidatePath('/settings/whatsapp')
    return { success: true, data: { id: v.id } }
  } catch (e) {
    if (e instanceof CredentialsKeyError) return { success: false, error: NO_KEY }
    throw e
  }
}

export type ActivationView = {
  number: WhatsAppNumberView | null
  webhookNote: string | null
  tokenExpiresAt: string | null
}

export async function activateWhatsAppNumber(id: string): Promise<Result<ActivationView>> {
  const ctx = await requireWaAdmin()
  if (!ctx) return { success: false, error: FORBIDDEN }
  if (!UUID_RE.test(id)) return { success: false, error: NOT_FOUND }
  if (!isCredentialsKeyConfigured()) return { success: false, error: NO_KEY }
  if (!(await getWhatsAppAddon(ctx.admin, ctx.tenantId)).enabled) return { success: false, code: 'ADDON_DISABLED', error: ADDON_DISABLED_MESSAGE }
  const admin = ctx.admin as any

  const { data: acc } = await admin
    .from('phone_accounts')
    .select('id, meta_phone_number_id, waba_id')
    .eq('id', id)
    .eq('is_deleted', false)
    .maybeSingle()
  if (!acc) return { success: false, error: NOT_FOUND }
  const { data: cred } = await admin
    .from('phone_account_credentials')
    .select('access_token_enc, app_secret_enc, verify_token_enc')
    .eq('phone_account_id', id)
    .maybeSingle()
  if (!cred?.access_token_enc || !cred?.app_secret_enc) {
    return { success: false, error: 'أدخل الـ Token والـ App Secret أولًا.' }
  }

  let accessToken: string, appSecret: string, verifyToken: string
  try {
    accessToken = decryptCredential(cred.access_token_enc, id, 'access_token')
    appSecret = decryptCredential(cred.app_secret_enc, id, 'app_secret')
    verifyToken = decryptCredential(cred.verify_token_enc, id, 'verify_token')
  } catch {
    return { success: false, error: 'تعذّر قراءة بيانات الربط المحفوظة. أعد إدخال الـ Token والـ App Secret.' }
  }

  const result = await activateNumber({
    phoneNumberId: acc.meta_phone_number_id,
    wabaId: acc.waba_id,
    accessToken,
    appSecret,
    callbackUrl: webhookUrlFor(id),
    verifyToken,
  })
  const now = new Date().toISOString()

  if (!result.ok) {
    await admin.from('phone_accounts').update({ status: 'pending', last_error: result.error, updated_at: now }).eq('id', id)
    revalidatePath('/settings/whatsapp')
    return { success: false, error: result.error }
  }

  const { error } = await admin
    .from('phone_accounts')
    .update({
      phone_number: result.info.display_phone_number,
      verified_name: result.info.verified_name,
      quality_rating: result.info.quality_rating,
      status: 'active',
      webhook_subscribed: result.webhook.subscribed,
      last_verified_at: now,
      last_error: null,
      updated_at: now,
    })
    .eq('id', id)
  if (error) return { success: false, error: duplicateOr(error, 'تم التحقق من البيانات لكن تعذّر حفظ النتيجة.') }

  revalidatePath('/settings/whatsapp')
  const all = await loadWhatsAppNumbers(admin)
  return {
    success: true,
    data: { number: all.find((n) => n.id === id) ?? null, webhookNote: result.webhook.note, tokenExpiresAt: result.tokenExpiresAt },
  }
}

/** New webhook verify token (e.g. if it leaked). Meta must verify the URL again. */
export async function regenerateVerifyToken(id: string): Promise<Result<undefined>> {
  const ctx = await requireWaAdmin()
  if (!ctx) return { success: false, error: FORBIDDEN }
  if (!UUID_RE.test(id)) return { success: false, error: NOT_FOUND }
  if (!isCredentialsKeyConfigured()) return { success: false, error: NO_KEY }
  if (!(await getWhatsAppAddon(ctx.admin, ctx.tenantId)).enabled) return { success: false, code: 'ADDON_DISABLED', error: ADDON_DISABLED_MESSAGE }
  const admin = ctx.admin as any
  const { data: acc } = await admin.from('phone_accounts').select('id').eq('id', id).eq('is_deleted', false).maybeSingle()
  if (!acc) return { success: false, error: NOT_FOUND }
  const now = new Date().toISOString()
  const { error } = await admin
    .from('phone_account_credentials')
    .update({ verify_token_enc: encryptCredential(generateVerifyToken(), id, 'verify_token'), updated_by: ctx.user.id, updated_at: now })
    .eq('phone_account_id', id)
  if (error) return { success: false, error: 'تعذّر إنشاء Verify Token جديد.' }
  await admin.from('phone_accounts').update({ webhook_verified_at: null, updated_at: now }).eq('id', id)
  revalidatePath('/settings/whatsapp')
  return { success: true, data: undefined }
}

/** Removes a number from the workspace and deletes its stored credentials. */
export async function removeWhatsAppNumber(id: string): Promise<Result<undefined>> {
  const ctx = await requireWaAdmin()
  if (!ctx) return { success: false, error: FORBIDDEN }
  if (!UUID_RE.test(id)) return { success: false, error: NOT_FOUND }
  const admin = ctx.admin as any
  const { data: acc } = await admin.from('phone_accounts').select('id').eq('id', id).eq('is_deleted', false).maybeSingle()
  if (!acc) return { success: false, error: NOT_FOUND }
  await admin.from('phone_account_credentials').delete().eq('phone_account_id', id)
  // Soft delete keeps old chats linked; the Meta ids are freed so the number can be added again.
  const { error } = await admin
    .from('phone_accounts')
    .update({
      is_deleted: true, status: 'inactive', meta_phone_number_id: null, phone_number: null,
      webhook_subscribed: false, webhook_verified_at: null, updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  if (error) return { success: false, error: 'تعذّر حذف الرقم.' }
  revalidatePath('/settings/whatsapp')
  return { success: true, data: undefined }
}

function duplicateOr(error: { code?: string } | null, fallback: string): string {
  return error?.code === '23505' ? 'هذا الرقم مسجّل بالفعل في مدار.' : fallback
}
