import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createTenantAdminClient, tenantForPhoneAccountId } from '@/lib/supabase/tenant'
import { decryptCredential } from '@/lib/whatsapp/credentials'

/**
 * Webhook of ONE WhatsApp number: /api/webhook/whatsapp/<phone_accounts.id>
 * Each number has its own verify token and Meta app secret (encrypted in
 * phone_account_credentials).
 *
 * W1: verification handshake (GET) and signature check (POST).
 * W2: message processing.
 */
export const dynamic = 'force-dynamic'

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
    .select('app_secret_enc, verify_token_enc')
    .eq('phone_account_id', accountId)
    .maybeSingle()
  if (!cred) return null
  return { admin, cred }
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
  const rawBody = await request.text()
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

  // Message processing arrives in W2. Acknowledge so Meta does not retry.
  return NextResponse.json({ received: true }, { status: 200 })
}
