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
 *   - restricts auth.admin user management to members of the tenant,
 *   - allows only the tenant-scoped service RPCs (SERVICE_RPCS), with
 *     `p_tenant` forced to this tenant; every other .rpc() throws,
 *   - blocks .storage, .schema() and .channel(), which have no tenant filter
 *     (use the signed-in user's RLS client for those),
 *   - sends `x-madar-actor: <user id>` when acting for a signed-in user, so the
 *     sys_audit_logs trigger records who made the change (migration
 *     20260110000001).
 */

/** Tables without a tenant_id column (global catalogues). */
const GLOBAL_TABLES = new Set(['permissions', 'tenants'])

/**
 * Service-only RPCs that take the workspace as `p_tenant`. The tenant admin
 * client always passes its own tenant. Any other RPC must go through the
 * signed-in user's RLS client.
 */
const SERVICE_RPCS = new Set([
  'mgr_daily_snapshot_service',
  'ai_consume_for_tenant',
  'wa_ingest_inbound_message',
  'wa_apply_status',
  'wa_queue_outbound',
  'wa_mark_sent',
])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Header read by public.audit_actor() (service-role requests only). */
const ACTOR_HEADER = 'x-madar-actor'

export class TenantAccessError extends Error {
  constructor(message = 'Not signed in or no active workspace') {
    super(message)
    this.name = 'TenantAccessError'
  }
}

function rawServiceClient(actorId?: string | null): SupabaseClient<Database> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createSupabaseClient<Database>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: actorId && UUID_RE.test(actorId) ? { [ACTOR_HEADER]: actorId } : {},
      // Never let Next's data cache serve service-role reads (cron / webhooks
      // must always see the current rows).
      fetch: (input: any, init?: any) => fetch(input, { ...init, cache: 'no-store' }),
    },
  })
}

/** Object whose every use throws: for client features with no tenant filter. */
function blocked(feature: string): any {
  const fail = () => {
    throw new TenantAccessError(`${feature} is not available on the tenant admin client; use the signed-in user's client`)
  }
  return new Proxy(fail, { get: fail, apply: fail })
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
export function createTenantAdminClient(
  tenantId: string,
  opts: { actorId?: string | null } = {},
): SupabaseClient<Database> {
  if (!tenantId) throw new TenantAccessError('tenantId is required')
  const client = rawServiceClient(opts.actorId)

  const scopedRpc = (fn: string, args?: Record<string, unknown>, rpcOpts?: any) => {
    if (!SERVICE_RPCS.has(fn)) {
      throw new TenantAccessError(`rpc('${fn}') is not allowed on the tenant admin client; use the signed-in user's client`)
    }
    if (args && 'p_tenant' in args && args.p_tenant !== tenantId) {
      throw new TenantAccessError(`rpc('${fn}') called for another workspace`)
    }
    return (client as any).rpc(fn, { ...(args || {}), p_tenant: tenantId }, rpcOpts)
  }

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
    /**
     * Lists ONLY the users of this tenant, in one query
     * (public.tenant_auth_users, service role only). Same shape as
     * auth.admin.listUsers(): { data: { users }, error }.
     */
    listUsers: async (params?: { page?: number; perPage?: number }) => {
      void params
      const { data, error } = await (client as any).rpc('tenant_auth_users', { p_tenant: tenantId })
      if (error) return { data: { users: [] as any[] }, error }
      const users = ((data ?? []) as any[]).map((u) => ({
        id: u.id as string,
        email: (u.email ?? undefined) as string | undefined,
        created_at: u.created_at as string,
        last_sign_in_at: (u.last_sign_in_at ?? undefined) as string | undefined,
        banned_until: (u.banned_until ?? undefined) as string | undefined,
        user_metadata: (u.user_metadata ?? {}) as Record<string, any>,
        app_metadata: (u.app_metadata ?? {}) as Record<string, any>,
      }))
      return { data: { users }, error: null }
    },
  }

  return new Proxy(client as any, {
    get(target, prop, receiver) {
      if (prop === 'from') return scopedFrom
      if (prop === 'rpc') return scopedRpc
      if (prop === 'storage') return blocked('storage')
      if (prop === 'schema') return blocked('schema()')
      if (prop === 'channel') return blocked('channel()')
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

/**
 * Signed-in user's context plus a service-role client locked to their tenant.
 * Writes made with it are attributed to the signed-in user in sys_audit_logs.
 */
export async function getTenantAdmin() {
  const ctx = await getTenantContext()
  return { ...ctx, admin: createTenantAdminClient(ctx.tenantId, { actorId: ctx.user.id }) }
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

/**
 * Resolve the tenant of a WhatsApp number by its phone_accounts id (the id in
 * /api/webhook/whatsapp/<id>). Deleted numbers resolve to null.
 */
export async function tenantForPhoneAccountId(phoneAccountId: string): Promise<string | null> {
  if (!UUID_RE.test(phoneAccountId)) return null
  const { data } = await (rawServiceClient() as any)
    .from('phone_accounts')
    .select('tenant_id')
    .eq('id', phoneAccountId)
    .eq('is_deleted', false)
    .maybeSingle()
  return data?.tenant_id ?? null
}

/**
 * Upload a file into this workspace's folder of a private storage bucket
 * (service role; the tenant admin client blocks .storage). The path must start
 * with "<tenantId>/" so one workspace can never write into another's folder.
 */
export async function uploadWorkspaceFile(
  tenantId: string,
  bucket: string,
  path: string,
  body: Uint8Array,
  contentType: string,
): Promise<{ error: string | null }> {
  if (!UUID_RE.test(tenantId) || !path.startsWith(`${tenantId}/`) || path.includes('..')) {
    return { error: 'path outside the workspace folder' }
  }
  const { error } = await rawServiceClient().storage.from(bucket).upload(path, body, { contentType, upsert: true })
  return { error: error ? error.message : null }
}

/** Short-lived signed URL for a file in this workspace's folder (service role). */
export async function signWorkspaceFile(
  tenantId: string,
  bucket: string,
  path: string,
  expiresInSeconds: number,
): Promise<string | null> {
  if (!UUID_RE.test(tenantId) || !path.startsWith(`${tenantId}/`) || path.includes('..')) return null
  const { data, error } = await rawServiceClient().storage.from(bucket).createSignedUrl(path, expiresInSeconds)
  return error ? null : data?.signedUrl ?? null
}
