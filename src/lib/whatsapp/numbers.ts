// Server-only: WhatsApp numbers of the signed-in workspace for /settings/whatsapp.
// Secrets never leave the server: the page gets hints (EAA•••9x2a) and the
// webhook verify token (which the admin must paste into Meta).
import { headers } from 'next/headers'
import { decryptCredential, isCredentialsKeyConfigured } from '@/lib/whatsapp/credentials'

export type WhatsAppNumberView = {
  id: string
  display_name: string
  phone_number: string | null
  meta_phone_number_id: string | null
  waba_id: string | null
  verified_name: string | null
  quality_rating: string | null
  status: 'active' | 'pending' | 'inactive' | 'suspended'
  auto_create_lead: boolean
  default_owner_id: string | null
  webhook_subscribed: boolean
  webhook_verified_at: string | null
  last_verified_at: string | null
  last_error: string | null
  created_at: string
  access_token_hint: string | null
  app_secret_hint: string | null
  verify_token: string | null
  callback_url: string
}

export const NUMBER_COLUMNS =
  'id, display_name, phone_number, meta_phone_number_id, waba_id, verified_name, quality_rating, status, ' +
  'auto_create_lead, default_owner_id, webhook_subscribed, webhook_verified_at, last_verified_at, last_error, created_at'

/** Public base URL of the app (NEXT_PUBLIC_SITE_URL, else the request host). */
export function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '')
  if (configured) return configured
  const h = headers()
  const host = h.get('x-forwarded-host') || h.get('host') || 'localhost:3000'
  const proto = h.get('x-forwarded-proto') || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https')
  return `${proto}://${host}`
}

export function webhookUrlFor(phoneAccountId: string): string {
  return `${siteUrl()}/api/webhook/whatsapp/${phoneAccountId}`
}

/** admin: the tenant-scoped service client (getTenantAdmin().admin). */
export async function loadWhatsAppNumbers(admin: any): Promise<WhatsAppNumberView[]> {
  const { data: rows } = await admin
    .from('phone_accounts')
    .select(NUMBER_COLUMNS)
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
  const accounts = (rows ?? []) as any[]
  if (accounts.length === 0) return []

  const { data: creds } = await admin
    .from('phone_account_credentials')
    .select('phone_account_id, access_token_hint, app_secret_hint, verify_token_enc')
    .in('phone_account_id', accounts.map((a) => a.id))
  const byId = new Map<string, any>(((creds ?? []) as any[]).map((c) => [c.phone_account_id, c]))
  const keyOk = isCredentialsKeyConfigured()

  return accounts.map((a) => {
    const c = byId.get(a.id)
    let verifyToken: string | null = null
    if (keyOk && c?.verify_token_enc) {
      try {
        verifyToken = decryptCredential(c.verify_token_enc, a.id, 'verify_token')
      } catch {
        verifyToken = null
      }
    }
    return {
      ...a,
      access_token_hint: c?.access_token_hint ?? null,
      app_secret_hint: c?.app_secret_hint ?? null,
      verify_token: verifyToken,
      callback_url: webhookUrlFor(a.id),
    } as WhatsAppNumberView
  })
}

export type WorkspaceMember = { id: string; full_name: string }

/** Active members (owner choices for auto-created leads). */
export async function loadWorkspaceMembers(admin: any): Promise<WorkspaceMember[]> {
  const { data } = await admin.from('profiles').select('id, full_name').eq('is_active', true).order('full_name')
  return ((data ?? []) as any[]).map((p) => ({ id: p.id, full_name: p.full_name || 'بدون اسم' }))
}
