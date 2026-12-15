import { cache } from 'react'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createClient } from '@/lib/supabase/server'

/**
 * Multi-tenant helpers.
 *
 * The service-role key bypasses Row Level Security, so any query made with it
 * could read or change another tenant's data. NEVER create a raw service-role
 * client in app code. Use one of these instead:
 *
 *   const { admin, tenantId, user } = await getTenantAdmin()
 *     -> for server actions / pages acting on behalf of the signed-in user.
 *
 *   const admin = createTenantAdminClient(tenantId)
 *     -> for webhooks / jobs where the tenant is resolved some other way
 *        (e.g. from the WhatsApp phone_number_id).
 *
 * The returned client automatically:
 *   - adds `.eq('tenant_id', tenantId)` to every select / update / delete,
 *   - stamps `tenant_id` on every insert / upsert,
 *   - restricts auth.admin user management to members of the tenant.
 */

/** Tables without a tenant_id column (global catalogues). */
const GLOBAL_TABLES = new Set(['permissions', 'tenants'])

export class TenantAccessError extends Error {
  constructor(message = 'Not signed in or no active workspace') {
    super(message)
    this.name = 'TenantAccessError'
  }
}

function rawServiceClient(): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createSupabaseClient<Database>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    // Never let Next's data cache serve service-role reads (cron / webhooks
    // must always see the current rows).
    global: { fetch: (input: any, init?: any) => fetch(input, { ...init, cache: 'no-store' }) },
  })
}

function stampTenant<T>(values: T, tenantId: string): T {
  if (Array.isArray(values)) return values.map((v) => ({ ...v, tenant_id: tenantId })) as T
  return { ...(values as object), tenant_id: tenantId } as T
}

function withoutTenant<T>(values: T): T {
  if (values && typeof values === 'object' && 'tenant_id' in (values as object)) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { tenant_id, ...rest } = values as Record<string, unknown>
    return rest as T
  }
  return values
}

/**
 * Service-role client locked to one tenant. See file header.
 */
export function createTenantAdminClient(tenantId: string): SupabaseClient<Database> {
  if (!tenantId) throw new TenantAccessError('tenantId is required')
  const client = rawServiceClient()

  const scopedFrom = (table: string) => {
    const qb: any = (client as any).from(table)
    if (GLOBAL_TABLES.has(table)) return qb
    return {
      select: (...args: any[]) => qb.select(...args).eq('tenant_id', tenantId),
      insert: (values: any, opts?: any) => qb.insert(stampTenant(values, tenantId), opts),
      upsert: (values: any, opts?: any) => qb.upsert(stampTenant(values, tenantId), opts),
      update: (values: any, opts?: any) => qb.update(withoutTenant(values), opts).eq('tenant_id', tenantId),
      delete: (opts?: any) => qb.delete(opts).eq('tenant_id', tenantId),
    }
  }

  /** Throws unless userId is a member of this tenant. */
  const assertMember = async (userId: string) => {
    const { data } = await (client as any)
      .from('profiles')
      .select('id')
      .eq('id', userId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (!data) throw new TenantAccessError('User does not belong to this workspace')
  }

  const memberIds = async (): Promise<Set<string>> => {
    const { data } = await (client as any).from('profiles').select('id').eq('tenant_id', tenantId)
    return new Set((data || []).map((r: { id: string }) => r.id))
  }

  const realAdmin = client.auth.admin
  const scopedAuthAdmin = {
    // New users always land in this tenant; tenant & role go in app_metadata,
    // which users cannot edit themselves (see handle_new_user()).
    createUser: (attrs: any) =>
      realAdmin.createUser({
        ...attrs,
        app_metadata: { ...(attrs?.app_metadata || {}), tenant_id: tenantId },
      }),
    updateUserById: async (userId: string, attrs: any) => {
      await assertMember(userId)
      const safe = { ...attrs }
      if (safe.app_metadata) safe.app_metadata = { ...safe.app_metadata, tenant_id: tenantId }
      return realAdmin.updateUserById(userId, safe)
    },
    deleteUser: async (userId: string, shouldSoftDelete?: boolean) => {
      await assertMember(userId)
      return realAdmin.deleteUser(userId, shouldSoftDelete)
    },
    getUserById: async (userId: string) => {
      await assertMember(userId)
      return realAdmin.getUserById(userId)
    },
    /** Lists ONLY the users of this tenant (pages through all auth users). */
    listUsers: async (params?: { page?: number; perPage?: number }) => {
      const ids = await memberIds()
      const users: any[] = []
      let page = 1
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data, error } = await realAdmin.listUsers({ page, perPage: 1000 })
        if (error) return { data: { users: [] as any[] }, error }
        const batch = Array.isArray(data?.users) ? data.users : []
        users.push(...batch.filter((u) => ids.has(u.id)))
        if (batch.length < 1000) break
        page += 1
      }
      void params
      return { data: { users }, error: null }
    },
  }

  return new Proxy(client as any, {
    get(target, prop, receiver) {
      if (prop === 'from') return scopedFrom
      if (prop === 'auth') return { ...target.auth, admin: scopedAuthAdmin }
      if (prop === 'tenantId') return tenantId
      return Reflect.get(target, prop, receiver)
    },
  }) as SupabaseClient<Database>
}

/**
 * Workspaces that get the scheduled daily manager report (service role).
 * The only cross-tenant read exposed to app code; returns ids and names only.
 */
export async function listReportTenants(): Promise<{ tenant_id: string; tenant_name: string }[]> {
  const { data, error } = await (rawServiceClient() as any).rpc('mgr_report_tenants')
  if (error) throw new Error(`mgr_report_tenants failed: ${error.message}`)
  return (data ?? []) as { tenant_id: string; tenant_name: string }[]
}

export type TenantContext = {
  user: { id: string; email?: string | null }
  tenantId: string
  /** RLS-enforced client acting as the signed-in user. Prefer this. */
  supabase: ReturnType<typeof createClient>
}

/**
 * Resolves the signed-in user and their active tenant.
 * Throws TenantAccessError when there is no session or the workspace is
 * suspended / expired (current_tenant_id() returns NULL).
 */
export const getTenantContext = cache(async function getTenantContext(): Promise<TenantContext> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new TenantAccessError()

  const { data: tenantId, error } = await (supabase as any).rpc('current_tenant_id')
  if (error || !tenantId) throw new TenantAccessError()

  return { user: { id: user.id, email: user.email }, tenantId: tenantId as string, supabase }
})

/** Signed-in user's context plus a service-role client locked to their tenant. */
export async function getTenantAdmin() {
  const ctx = await getTenantContext()
  return { ...ctx, admin: createTenantAdminClient(ctx.tenantId) }
}

/**
 * Resolve the tenant that owns a WhatsApp Cloud API phone number.
 * Used by webhooks, which have no signed-in user.
 */
export async function tenantForMetaPhoneNumberId(phoneNumberId: string): Promise<string | null> {
  const client = rawServiceClient() as any
  const { data: pa } = await client
    .from('phone_accounts')
    .select('tenant_id')
    .eq('meta_phone_number_id', phoneNumberId)
    .maybeSingle()
  if (pa?.tenant_id) return pa.tenant_id
  const { data: wa } = await client
    .from('wa_accounts')
    .select('tenant_id')
    .eq('wa_account_id', phoneNumberId)
    .maybeSingle()
  return wa?.tenant_id ?? null
}
