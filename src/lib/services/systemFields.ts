import { unstable_cache } from 'next/cache'
import { createTenantAdminClient, getTenantContext } from '@/lib/supabase/tenant'
import type { SystemField } from '@/types/database'

/**
 * Cached fetch for system_fields configuration.
 * System fields define CRM fields and change very rarely (only when an admin modifies them).
 *
 * Multi-tenant: tenantId is an argument of the cached function, so it is part of
 * the cache key and each tenant gets its own cache entry.
 *
 * Cache TTL: 1 hour (3600 seconds)
 * Tag: 'system_fields' (revalidated immediately when fields/layouts are modified in admin settings)
 */
const getCachedSystemFieldsForTenant = unstable_cache(
  async (tenantId: string, module: string): Promise<SystemField[]> => {
    const supabase = createTenantAdminClient(tenantId) as any
    const { data, error } = await supabase
      .from('system_fields')
      .select('*')
      .eq('module', module)
      .eq('is_active', true)
      .order('section_name', { ascending: true })
      .order('display_order', { ascending: true })

    if (error) {
      console.error('[getCachedSystemFields] Error querying system_fields:', error.message)
      return []
    }

    return (data || []) as SystemField[]
  },
  ['system-fields-cache-v2'],
  {
    revalidate: 3600,
    tags: ['system_fields'],
  }
)

/** System fields of the signed-in user's tenant. */
export async function getCachedSystemFields(module: string = 'LEADS'): Promise<SystemField[]> {
  const { tenantId } = await getTenantContext()
  return getCachedSystemFieldsForTenant(tenantId, module)
}
