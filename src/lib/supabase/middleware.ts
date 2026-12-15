import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/types/database'

/** Pages reachable without a session. */
const PUBLIC_PREFIXES = ['/login', '/signup', '/auth', '/privacy', '/terms', '/data-deletion']
/** Legal pages: open to everyone, signed in or not, locked or not (Meta review needs them public). */
const LEGAL = ['/privacy', '/terms', '/data-deletion']
/** Pages a signed-in user must not see (they bounce to the app). */
const GUEST_ONLY = ['/login', '/signup']
/** Shown to signed-in users whose workspace has no access (trial ended / suspended). */
const LOCKED_PATH = '/locked'
/** Platform (SaaS owner) panel: gated by platform_admins only, never by the tenant lock. */
const SUPER_ADMIN_PREFIX = '/super-admin'

function matches(pathname: string, prefixes: string[]) {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/**
 * Middleware helper that:
 *  1. Refreshes the Supabase Auth session cookie on every request.
 *  2. Sends signed-out users to /login (except public pages).
 *  3. Sends signed-in users away from /login and /signup.
 *  4. /super-admin is reachable ONLY by rows in platform_admins (fail closed)
 *     and is exempt from the workspace gate below, so a platform admin whose
 *     own workspace is locked (or who has none) can still use the panel.
 *  5. Workspace access gate: if the tenant is suspended / cancelled / its trial
 *     expired, every app page redirects to /locked, and /locked redirects back
 *     to the app once access returns. /locked never redirects to itself and
 *     the logout action posts to /locked, so there is no redirect loop.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresh session – MUST NOT be removed.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl

  // Redirect that keeps any refreshed auth cookies.
  const redirectTo = (path: string) => {
    const url = request.nextUrl.clone()
    url.pathname = path
    url.search = ''
    const res = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c))
    return res
  }

  // ── Signed out ────────────────────────────────────────────────────────────
  if (!user) {
    if (matches(pathname, PUBLIC_PREFIXES)) return supabaseResponse
    return redirectTo('/login')
  }

  // ── Signed in ─────────────────────────────────────────────────────────────
  if (matches(pathname, GUEST_ONLY)) return redirectTo('/')
  if (matches(pathname, ['/auth'])) return supabaseResponse
  if (matches(pathname, LEGAL)) return supabaseResponse

  // Platform admin panel: only platform_admins; independent of any workspace.
  if (matches(pathname, [SUPER_ADMIN_PREFIX])) {
    const { data: isPlatformAdmin, error: paError } = await (supabase as any).rpc('is_platform_admin')
    if (paError || isPlatformAdmin !== true) {
      // Fail closed here: nobody gets the panel unless the DB says so.
      return redirectTo('/')
    }
    return supabaseResponse
  }

  // Workspace access gate (one RPC; works even when the workspace is locked).
  const { data, error } = await (supabase as any).rpc('get_my_subscription')
  if (error) {
    // Fail open: data stays protected by RLS regardless; a transient error
    // must not lock every employee out.
    console.error('[middleware] get_my_subscription failed:', error.message)
    return supabaseResponse
  }
  const sub = Array.isArray(data) ? data[0] : data
  const hasAccess = Boolean(sub?.has_access)

  if (pathname === LOCKED_PATH) {
    return hasAccess ? redirectTo('/') : supabaseResponse
  }
  if (!hasAccess) return redirectTo(LOCKED_PATH)

  return supabaseResponse
}
