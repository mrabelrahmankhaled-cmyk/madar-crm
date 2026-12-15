// Server-only (Server Components). Per-request session data, fetched once.
//
// Rendering vs. mutating:
//  * Pages and layouts use getSessionUser() / getSessionContext(). The
//    middleware has already verified the session with auth.getUser() on this
//    request (and refreshed the cookie), so here the JWT is verified locally
//    with getClaims() (asymmetric keys; supabase-js falls back to a getUser()
//    network check for symmetric/HS256 projects).
//  * Server actions and route handlers that change data keep the strict,
//    server-verified auth.getUser() (getTenantContext / getCallerProfile).
//  * Authorization never relies on this alone: every query still goes through
//    RLS with the user's own token.
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import type { AppRole } from '@/types/database'
import type { MySubscription } from '@/lib/billing/subscription'

export interface SessionProfile {
  full_name: string
  role: AppRole
  team_id: string | null
  dynamic_role_id: string | null
  dynamic_role_name: string | null
  scope_level: string | null
}

export interface SessionContext {
  userId: string
  email: string | null
  /** NULL when the workspace is locked (suspended / expired). */
  tenantId: string | null
  /** NULL when the workspace is locked (RLS hides the profile). */
  profile: SessionProfile | null
  permissions: ReadonlySet<string>
  scopeIds: string[]
  transferScopeIds: string[]
  subscription: MySubscription | null
}

/** One Supabase client per request (shared by layout and page). */
export const getRequestSupabase = cache(() => createClient())

/** Signed-in user from the locally verified JWT, or null. */
export const getSessionUser = cache(async (): Promise<{ id: string; email: string | null } | null> => {
  const supabase = getRequestSupabase()
  const { data, error } = await (supabase.auth as any).getClaims()
  const claims = data?.claims
  if (error || !claims?.sub) return null
  return { id: String(claims.sub), email: (claims.email as string | undefined) ?? null }
})

/**
 * Role, permissions, data scope, tenant and subscription in ONE database call
 * (get_session_context). Null when signed out. Throws when the call fails, so
 * a missing migration or outage shows an error instead of a misleading redirect.
 */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const user = await getSessionUser()
  if (!user) return null

  const { data, error } = await (getRequestSupabase() as any).rpc('get_session_context')
  if (error) {
    console.error('[session] get_session_context failed:', error.message)
    throw new Error('Session context unavailable')
  }
  if (!data) return null

  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])
  return {
    userId: user.id,
    email: user.email,
    tenantId: data.tenant_id ?? null,
    profile: (data.profile as SessionProfile | null) ?? null,
    permissions: new Set(ids(data.permissions)),
    scopeIds: ids(data.scope_ids),
    transferScopeIds: ids(data.transfer_scope_ids),
    subscription: (data.subscription as MySubscription | null) ?? null,
  }
})

/** has_permission() equivalent from the already-loaded context. */
export function can(ctx: SessionContext | null, permission: string): boolean {
  return !!ctx?.permissions.has(permission)
}
