import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createTenantAdminClient, tenantForPhoneAccountId, uploadWorkspaceFile } from '@/lib/supabase/tenant'
import { decryptCredential } from '@/lib/whatsapp/credentials'
import { processWebhook } from '@/lib/whatsapp/inbound'
import { WHATSAPP_MEDIA_BUCKET } from '@/lib/whatsapp/media'
import { getWhatsAppAddon } from '@/lib/whatsapp/addon'

/**
 * Webhook of ONE WhatsApp number: /api/webhook/whatsapp/<phone_accounts.id>
 * Each number has its own verify token and Meta app secret (encrypted in
 * phone_account_credentials).
 *
 * GET: verification handshake. POST: signature check, then every message and
 * status of the payload (lib/whatsapp/inbound.ts). Returns 500 only when a
 * message could not be stored, so Meta retries (storage is idempotent on wamid).
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BODY_BYTES = 1024 * 1024

const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })

function sameSecret(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest()
  const hb = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(ha, hb)
}

async function loadAccount(accountId: string) {
  const tenantId = await tenantForPhoneAccountId(accountId)
  if (!tenantId) return null
  const admin = createTenantAdminClient(tenantId) as any
  const { data: cred } = await admin
    .from('phone_account_credentials')
    .select('app_secret_enc, verify_token_enc, access_token_enc')
    .eq('phone_account_id', accountId)
    .maybeSingle()
  if (!cred) return null
  return { admin, cred, tenantId }
}

export async function GET(request: NextRequest, { params }: { params: { accountId: string } }) {
  const q = request.nextUrl.searchParams
  const mode = q.get('hub.mode')
  const token = q.get('hub.verify_token')
  const challenge = q.get('hub.challenge') ?? ''
  if (mode !== 'subscribe' || !token) return forbidden()

  const acc = await loadAccount(params.accountId)
  if (!acc) return forbidden()
  let expected: string
  try {
    expected = decryptCredential(acc.cred.verify_token_enc, params.accountId, 'verify_token')
  } catch {
    return forbidden() // fail closed (missing / wrong WA_CREDENTIALS_KEY)
  }
  if (!sameSecret(token, expected)) return forbidden()

  await acc.admin
    .from('phone_accounts')
    .update({ webhook_verified_at: new Date().toISOString() })
    .eq('id', params.accountId)

  return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

export async function POST(request: NextRequest, { params }: { params: { accountId: string } }) {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ error: 'Too large' }, { status: 413 })
  const rawBody = await request.text()
  if (rawBody.length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Too large' }, { status: 413 })
  const signature = request.headers.get('x-hub-signature-256')
  if (!signature?.startsWith('sha256=')) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })

  const acc = await loadAccount(params.accountId)
  if (!acc?.cred.app_secret_enc) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  let appSecret: string
  try {
    appSecret = decryptCredential(acc.cred.app_secret_enc, params.accountId, 'app_secret')
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  const received = signature.slice('sha256='.length)
  if (!/^[0-9a-f]{64}$/i.test(received) ||
      !crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: any
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ received: true }, { status: 200 }) // signed but unreadable: nothing to retry
  }

  // Paid add-on off: acknowledge (so Meta keeps the webhook healthy) but store nothing.
  if (!(await getWhatsAppAddon(acc.admin, acc.tenantId)).enabled) {
    return NextResponse.json({ received: true, skipped: 'addon_disabled' }, { status: 200 })
  }

  const { data: account } = await acc.admin
    .from('phone_accounts')
    .select('meta_phone_number_id')
    .eq('id', params.accountId)
    .eq('is_deleted', false)
    .maybeSingle()
  if (!account?.meta_phone_number_id) return NextResponse.json({ received: true }, { status: 200 })

  let creds: { accessToken: string; appSecret: string } | null = null
  if (acc.cred.access_token_enc) {
    try {
      creds = { accessToken: decryptCredential(acc.cred.access_token_enc, params.accountId, 'access_token'), appSecret }
    } catch {
      creds = null // messages are still stored; media gets an error note
    }
  }

  const summary = await processWebhook(body, {
    tenantId: acc.tenantId,
    accountId: params.accountId,
    metaPhoneNumberId: String(account.meta_phone_number_id),
    creds,
    admin: acc.admin,
    upload: (path, bytes, type) => uploadWorkspaceFile(acc.tenantId, WHATSAPP_MEDIA_BUCKET, path, bytes, type),
  })
  if (summary.messages || summary.statuses) {
    console.log(JSON.stringify({ scope: 'wa_webhook', event: 'processed', account: params.accountId, ...summary }))
  }
  return NextResponse.json({ received: true }, { status: summary.errors > 0 ? 500 : 200 })
}
