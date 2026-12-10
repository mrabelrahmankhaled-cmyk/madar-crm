import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from '@/types/database'

/**
 * Creates a Supabase client for use in Server Components,
 * Server Actions, and Route Handlers.
 */
export function createClient() {
  const cookieStore = cookies()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // setAll called from a Server Component – safe to ignore.
          }
        },
      },
    }
  )
}

// NOTE: there is intentionally no raw service-role client here.
// The service-role key bypasses Row Level Security and therefore tenant
// isolation. Use getTenantAdmin() / createTenantAdminClient() from
// '@/lib/supabase/tenant', which lock every query to one tenant.
