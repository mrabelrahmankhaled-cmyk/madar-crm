import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

/**
 * Server-side gate for /super-admin pages (the middleware checks too).
 * Uses the caller's own session: every platform RPC re-checks
 * is_platform_admin() inside the database, so this is defence in depth.
 */
export async function requirePlatformAdmin() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: ok, error } = await supabase.rpc('is_platform_admin')
  if (error || ok !== true) redirect('/')
  return { supabase, user }
}

/** For server actions: returns the client or null (never redirects). */
export async function platformClientOrNull() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: ok, error } = await supabase.rpc('is_platform_admin')
  if (error || ok !== true) return null
  return supabase
}
