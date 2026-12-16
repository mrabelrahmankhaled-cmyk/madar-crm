// Server-only: checks a workspace's own Meta credentials against the Graph API
// and subscribes its app to the WABA webhooks.
import { createHmac } from 'crypto'

/** Graph API version (override with META_GRAPH_VERSION, e.g. v27.0). */
export function graphVersion(): string {
  const v = process.env.META_GRAPH_VERSION?.trim()
  return v && /^v\d+\.\d+$/.test(v) ? v : 'v26.0'
}

function graphBase(): string {
  // Tests point this at a local mock. Production: https://graph.facebook.com
  return (process.env.META_GRAPH_BASE_URL?.trim() || 'https://graph.facebook.com').replace(/\/$/, '')
}

const TIMEOUT_MS = 10_000
const MIN_TOKEN_LIFETIME_MS = 7 * 24 * 3600 * 1000

export type GraphError = { status: number; code?: number; subcode?: number; message?: string; network?: boolean }

type GraphResult<T> = { ok: true; data: T } | { ok: false; error: GraphError }

/** HMAC-SHA256 of the token with the app secret: Meta rejects it if the secret is not the token's app. */
export function appSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken).digest('hex')
}

export async function graphCall<T>(
  method: 'GET' | 'POST',
  path: string,
  creds: { accessToken: string; appSecret: string },
  opts: { query?: Record<string, string>; body?: Record<string, unknown> } = {},
): Promise<GraphResult<T>> {
  const url = new URL(`${graphBase()}/${graphVersion()}/${path}`)
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v)
  url.searchParams.set('appsecret_proof', appSecretProof(creds.accessToken, creds.appSecret))
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
    })
    const json: any = await res.json().catch(() => ({}))
    if (!res.ok || json?.error) {
      return {
        ok: false,
        error: {
          status: res.status,
          code: json?.error?.code,
          subcode: json?.error?.error_subcode,
          message: typeof json?.error?.message === 'string' ? json.error.message.slice(0, 300) : undefined,
        },
      }
    }
    return { ok: true, data: json as T }
  } catch {
    return { ok: false, error: { status: 0, network: true } }
  } finally {
    clearTimeout(timer)
  }
}

/** Arabic message for a Graph API error (never includes the token). */
export function graphErrorMessage(e: GraphError): string {
  if (e.network) return 'تعذّر الاتصال بخوادم ميتا. حاول مرة أخرى بعد قليل.'
  const msg = (e.message || '').toLowerCase()
  if (msg.includes('appsecret_proof')) return 'الـ App Secret لا يطابق التطبيق الذي أُنشئ منه الـ Token. انسخه من إعدادات التطبيق في Meta for Developers (Settings → Basic).'
  if (e.code === 190) return 'الـ Token غير صالح أو انتهت صلاحيته. استخدم Permanent Token لمستخدم النظام (System User) وليس الـ Token المؤقت.'
  if (e.code === 10 || e.code === 200 || (e.code !== undefined && e.code >= 200 && e.code < 300)) {
    return 'الـ Token لا يملك الصلاحيات المطلوبة. فعّل whatsapp_business_management و whatsapp_business_messaging لمستخدم النظام.'
  }
  if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613 || e.code === 80007) {
    return 'تم تجاوز حد الطلبات لدى ميتا. حاول بعد بضع دقائق.'
  }
  if (e.code === 100 && (e.subcode === 33 || msg.includes('does not exist') || msg.includes('unsupported get request'))) {
    return 'الرقم التعريفي غير صحيح، أو الـ Token لا يملك صلاحية عليه. راجع Phone Number ID و WABA ID.'
  }
  return 'رفضت ميتا البيانات المُدخلة. راجع الخانات وحاول مرة أخرى.'
}

export type NumberInfo = {
  display_phone_number: string
  verified_name: string | null
  quality_rating: string | null
}

export type ActivationResult =
  | {
      ok: true
      info: NumberInfo
      webhook: { subscribed: boolean; override: boolean; note: string | null }
      tokenExpiresAt: string | null
    }
  | { ok: false; error: string }

/**
 * Checks the credentials and subscribes the app to the WABA webhooks.
 *  1. GET /<phone_number_id>: token + app secret (appsecret_proof) + number.
 *  2. GET /<waba_id>/phone_numbers: the number belongs to this WABA.
 *  3. POST /<waba_id>/subscribed_apps with override_callback_uri + verify_token
 *     (Meta verifies the callback URL immediately). If Meta refuses the
 *     override, subscribe without it: activation still succeeds and the
 *     webhook must then be set by hand in the app dashboard.
 *  Before 3: debug_token (best effort) refuses tokens that expire within 7 days.
 */
export async function activateNumber(input: {
  phoneNumberId: string
  wabaId: string
  accessToken: string
  appSecret: string
  callbackUrl: string
  verifyToken: string
}): Promise<ActivationResult> {
  const creds = { accessToken: input.accessToken, appSecret: input.appSecret }

  const num = await graphCall<{ id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string }>(
    'GET', encodeURIComponent(input.phoneNumberId), creds,
    { query: { fields: 'display_phone_number,verified_name,quality_rating' } },
  )
  if (!num.ok) return { ok: false, error: graphErrorMessage(num.error) }
  if (!num.data.display_phone_number) return { ok: false, error: 'لم تُرجع ميتا رقم الهاتف لهذا الـ Phone Number ID.' }

  const list = await graphCall<{ data?: { id: string }[] }>(
    'GET', `${encodeURIComponent(input.wabaId)}/phone_numbers`, creds,
    { query: { fields: 'id', limit: '200' } },
  )
  if (!list.ok) return { ok: false, error: graphErrorMessage(list.error) }
  if (!(list.data.data ?? []).some((p) => String(p.id) === String(input.phoneNumberId))) {
    return { ok: false, error: 'رقم الهاتف لا ينتمي لحساب واتساب للأعمال (WABA ID) المُدخل.' }
  }

  let tokenExpiresAt: string | null = null
  const dbg = await graphCall<{ data?: { expires_at?: number } }>(
    'GET', 'debug_token', creds, { query: { input_token: input.accessToken } },
  )
  if (dbg.ok && typeof dbg.data.data?.expires_at === 'number' && dbg.data.data.expires_at > 0) {
    tokenExpiresAt = new Date(dbg.data.data.expires_at * 1000).toISOString()
  }

  // Short-lived tokens (e.g. the 24-hour token from the API Setup page) would
  // stop the service within days: refuse them.
  if (tokenExpiresAt && new Date(tokenExpiresAt).getTime() - Date.now() < MIN_TOKEN_LIFETIME_MS) {
    return { ok: false, error: 'هذا Token مؤقت وينتهي قريبًا. أنشئ Permanent Token لمستخدم النظام (System User) من Business Settings واستخدمه بدلًا منه.' }
  }

  let webhook: { subscribed: boolean; override: boolean; note: string | null }
  const sub = await graphCall<{ success?: boolean }>(
    'POST', `${encodeURIComponent(input.wabaId)}/subscribed_apps`, creds,
    { body: { override_callback_uri: input.callbackUrl, verify_token: input.verifyToken } },
  )
  if (sub.ok && sub.data.success !== false) {
    webhook = { subscribed: true, override: true, note: null }
  } else {
    const plain = await graphCall<{ success?: boolean }>('POST', `${encodeURIComponent(input.wabaId)}/subscribed_apps`, creds)
    if (plain.ok && plain.data.success !== false) {
      webhook = { subscribed: true, override: false, note: 'لم تقبل ميتا ضبط رابط الـ Webhook تلقائيًا. أضف الرابط والـ Verify Token يدويًا في إعدادات WhatsApp داخل تطبيقك على Meta for Developers.' }
    } else {
      const err = plain.ok ? { status: 200 } : plain.error
      webhook = { subscribed: false, override: false, note: `تعذّر ربط الـ Webhook: ${graphErrorMessage(err)}` }
    }
  }

  return {
    ok: true,
    info: {
      display_phone_number: num.data.display_phone_number,
      verified_name: num.data.verified_name ?? null,
      quality_rating: num.data.quality_rating ?? null,
    },
    webhook,
    tokenExpiresAt,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Inbound media (W2)
// ─────────────────────────────────────────────────────────────────────────────

/** Largest inbound file stored (bytes). WA_MEDIA_MAX_BYTES overrides (default 20 MB). */
export function maxMediaBytes(): number {
  const n = Number(process.env.WA_MEDIA_MAX_BYTES)
  return Number.isFinite(n) && n > 0 ? n : 20 * 1024 * 1024
}

const MEDIA_HOST_SUFFIXES = ['fbsbx.com', 'facebook.com', 'fbcdn.net', 'whatsapp.net']

/** Meta media URLs only (plus the configured Graph host, for tests). */
function isAllowedMediaUrl(raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  const base = new URL(graphBase())
  if (u.host === base.host && u.protocol === base.protocol) return true
  if (u.protocol !== 'https:') return false
  return MEDIA_HOST_SUFFIXES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`))
}

export type MediaDownload =
  | { ok: true; bytes: Uint8Array; mimeType: string }
  | { ok: false; reason: 'too_large' | 'meta' | 'network' | 'bad_url'; message: string }

/** GET /<media id> for the short-lived URL, then download it (size-capped). */
export async function downloadMetaMedia(
  mediaId: string,
  creds: { accessToken: string; appSecret: string },
): Promise<MediaDownload> {
  const max = maxMediaBytes()
  const tooLarge = (): MediaDownload => ({ ok: false, reason: 'too_large', message: `الملف أكبر من الحد المسموح (${Math.round(max / 1024 / 1024)} ميجابايت) ولم يُحفظ.` })

  const info = await graphCall<{ url?: string; mime_type?: string; file_size?: number }>(
    'GET', encodeURIComponent(mediaId), creds,
  )
  if (!info.ok) return { ok: false, reason: info.error.network ? 'network' : 'meta', message: graphErrorMessage(info.error) }
  if (typeof info.data.file_size === 'number' && info.data.file_size > max) return tooLarge()
  if (!info.data.url || !isAllowedMediaUrl(info.data.url)) {
    return { ok: false, reason: 'bad_url', message: 'رابط الملف من ميتا غير صالح.' }
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30_000)
  try {
    const res = await fetch(info.data.url, {
      headers: { Authorization: `Bearer ${creds.accessToken}` },
      signal: ctrl.signal,
      cache: 'no-store',
    })
    if (res.url && !isAllowedMediaUrl(res.url)) return { ok: false, reason: 'bad_url', message: 'رابط الملف من ميتا غير صالح.' }
    if (!res.ok || !res.body) return { ok: false, reason: 'meta', message: 'تعذّر تنزيل الملف من ميتا.' }
    const declared = Number(res.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > max) return tooLarge()

    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > max) {
        ctrl.abort()
        return tooLarge()
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(total)
    let off = 0
    for (const c of chunks) {
      bytes.set(c, off)
      off += c.byteLength
    }
    const mimeType = (info.data.mime_type || res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim()
    return { ok: true, bytes, mimeType }
  } catch {
    return { ok: false, reason: 'network', message: 'تعذّر تنزيل الملف من ميتا.' }
  } finally {
    clearTimeout(timer)
  }
}
