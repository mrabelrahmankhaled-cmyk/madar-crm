import { createClient } from '@/lib/supabase/server'
import { getTenantAdmin } from '@/lib/supabase/tenant'

interface AuditLogOptions {
  userId: string
  action: string
  entity: string
  entityId?: string
  details?: any
}

/**
 * Server-side utility to log actions to the unified audit_logs table.
 * Uses the standard Supabase client for the current session. 
 * Note: the `audit_logs` table RLS allows inserts from the Service Role or via SECURITY DEFINER,
 * but wait, if we are calling this from Server Actions, the RLS policy we created only allows SELECT.
 * To INSERT into `audit_logs` without RLS blocking it, we must either:
 * a) Add an RLS policy for INSERT (e.g. users can insert their own logs).
 * b) Use the Service Role Key to insert the log.
 * We will use the Service Role Key here to guarantee the log is saved safely.
 */
export async function logAuditAction({
  userId,
  action,
  entity,
  entityId,
  details,
}: AuditLogOptions) {
  try {
    const adminClient = (await getTenantAdmin()).admin as any

    const { error } = await adminClient.from('audit_logs').insert({
      entity_id: entityId || '00000000-0000-0000-0000-000000000000',
      action: action,
      entity: entity,
      details: details,
      user_id: userId,
    })

    if (error) {
      console.error('[Audit Log] Failed to insert audit log:', error)
    }
  } catch (err) {
    console.error('[Audit Log] Exception while logging:', err)
  }
}
