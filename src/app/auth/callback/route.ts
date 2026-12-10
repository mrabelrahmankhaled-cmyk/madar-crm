import { NextResponse, type NextRequest } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'

/**
 * Landing point for Supabase email links (signup confirmation, magic link,
 * password recovery). Supports both formats:
 *   - PKCE:        /auth/callback?code=...                (default Supabase template)
 *   - Token hash:  /auth/callback?token_hash=...&type=... (custom email templates)
 * On success the session cookie is set and the user goes into the app; on
 * failure they land on /login with a readable message.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl
  const code = url.searchParams.get('code')
  const tokenHash = url.searchParams.get('token_hash')
  const type = url.searchParams.get('type') as EmailOtpType | null
  const next = safeNext(url.searchParams.get('next'))

  const supabase = createClient()
  let ok = false

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    ok = !error
    if (error) console.error('[auth/callback] exchangeCodeForSession:', error.message)
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    ok = !error
    if (error) console.error('[auth/callback] verifyOtp:', error.message)
  }

  const target = url.clone()
  target.search = ''
  if (ok) {
    target.pathname = next
  } else {
    target.pathname = '/login'
    target.searchParams.set('error', 'confirm_failed')
  }
  return NextResponse.redirect(target)
}

/** Only allow same-site relative paths (prevents open redirects). */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'
  return value
}
