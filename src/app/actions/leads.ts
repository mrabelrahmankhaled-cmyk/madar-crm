'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import type { AppRole, CustomData, Json } from '@/types/database'
import { createNotification } from '@/lib/notifications/server'
import { normalizePhoneNumber } from '@/lib/utils/phone'
import { getTenantAdmin } from '@/lib/supabase/tenant'

// ─────────────────────────────────────────────────────────────────────────────
//  Result type
// ─────────────────────────────────────────────────────────────────────────────

export type LeadActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> }

// ─────────────────────────────────────────────────────────────────────────────
//  Zod schema — base lead fields
// ─────────────────────────────────────────────────────────────────────────────

const createLeadSchema = z.object({
  lead_name: z
    .string({ required_error: 'Customer name is required' })
    .min(2, 'Name must be at least 2 characters')
    .trim(),

  unified_phone: z
    .string({ required_error: 'Unified phone is required' })
    .min(7, 'Phone number must be at least 7 digits')
    .trim()
    .transform(val => normalizePhoneNumber(val)),

  lead_source: z.string().trim().optional().nullable(),
  lead_status: z.string().trim().optional().nullable(),

  last_contact_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
    .optional()
    .nullable(),

  owner_id: z.string().uuid().optional().nullable(),
})

export type CreateLeadBaseInput = z.infer<typeof createLeadSchema>

// ─────────────────────────────────────────────────────────────────────────────
//  Helper — resolve caller role
// ─────────────────────────────────────────────────────────────────────────────

async function getCallerProfile(): Promise<{
  userId: string
  role: AppRole
  fullName: string
} | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('profiles')
    .select('role, full_name')
    .eq('id', user.id)
    .single<{ role: AppRole, full_name: string }>()

  if (!data) return null
  return { userId: user.id, role: data.role, fullName: data.full_name }
}

// ─────────────────────────────────────────────────────────────────────────────
//  createLead
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Inserts a new lead row.
 *
 * @param baseData   The hardcoded base columns (validated by Zod).
 * @param customData A key→value map where keys are system_fields.field_name
 *                   values. Stored verbatim in leads.custom_data (JSONB).
 */
export async function createLead(
  baseData: CreateLeadBaseInput,
  customData: Record<string, string | boolean | number | null>,
): Promise<LeadActionResult<{ id: string }>> {
  // ── 1. Validate base data ──────────────────────────────────────────────────
  const parsed = createLeadSchema.safeParse(baseData)
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {}
    for (const [key, issues] of Object.entries(
      parsed.error.flatten().fieldErrors,
    )) {
      fieldErrors[key] = issues ?? []
    }
    return { success: false, error: 'Validation failed.', fieldErrors }
  }

  // ── 2. Auth check ──────────────────────────────────────────────────────────
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized: please log in.' }

  // The insert below uses the service role, so the permission is checked here
  // (same rule the leads page uses to show the "new lead" button).
  const permClient = createClient()
  const { data: canAdd } = await (permClient.rpc as any)('has_permission', { req_permission: 'add_clients' })
  if (!canAdd && caller.role !== 'ADMIN') {
    return { success: false, error: 'Forbidden: you do not have permission to add leads.' }
  }

  // ── 3. Build custom_data JSONB — strip empty strings → null ───────────────
  const cleanCustomData: CustomData = {}
  for (const [key, value] of Object.entries(customData)) {
    // Omit empty / undefined values to keep the JSONB lean
    if (value !== '' && value !== undefined) {
      cleanCustomData[key] = value as Json
    }
  }

  // ── 4. Determine Owner ─────────────────────────────────────────────────────
  const supabase = createClient()
  const { data: canTransfer } = await (supabase.rpc as any)('has_permission', { req_permission: 'transfer_leads' })

  let finalOwnerId = caller.userId
  if (
    parsed.data.owner_id &&
    parsed.data.owner_id !== caller.userId &&
    canTransfer
  ) {
    // Only an employee the caller may assign leads to (their transfer scope,
    // which is always inside their own workspace).
    const { data: allowed } = await (supabase.rpc as any)('get_transfer_users_in_my_scope', { p_user_id: caller.userId })
    const allowedIds = new Set(
      (Array.isArray(allowed) ? allowed : []).map((r: any) =>
        typeof r === 'string' ? r : r?.get_transfer_users_in_my_scope ?? Object.values(r ?? {})[0],
      ),
    )
    if (!allowedIds.has(parsed.data.owner_id)) {
      return { success: false, error: 'Forbidden: you cannot assign leads to this employee.' }
    }
    finalOwnerId = parsed.data.owner_id
  }

  // ── 5. Insert ──────────────────────────────────────────────────────────────
  const adminClient = (await getTenantAdmin()).admin as any

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: inserted, error } = await (adminClient.from('leads') as any)
    .insert({
      owner_id: finalOwnerId,
      lead_name: parsed.data.lead_name,
      unified_phone: parsed.data.unified_phone,
      lead_source: parsed.data.lead_source ?? null,
      lead_status: parsed.data.lead_status?.trim() || 'عميل جديد',
      last_contact_date: parsed.data.last_contact_date ?? null,
      custom_data: cleanCustomData,
    })
    .select('id')
    .single() as { data: { id: string } | null; error: { code: string; message: string } | null }

  if (error) {
    if (error.code === '23505') {
      return {
        success: false,
        error: `The phone number "${parsed.data.unified_phone}" is already registered to another lead.`,
        fieldErrors: { unified_phone: ['This phone number already exists.'] },
      }
    }
    return { success: false, error: error.message }
  }

  if (!inserted) return { success: false, error: 'Insert returned no data.' }

  // Fix: Since we used adminClient, the Postgres trigger recorded user_id as NULL 
  // We must explicitly set it to the caller's ID for the CREATE action.
  const timeWindow = new Date(Date.now() - 120000).toISOString()
  await adminClient
    .from('sys_audit_logs')
    .update({ user_id: caller.userId, user_name: caller.fullName })
    .eq('record_id', inserted.id)
    .eq('table_name', 'leads')
    .eq('action', 'CREATE')
    .gte('created_at', timeWindow)

  revalidatePath('/leads')
  return { success: true, data: { id: inserted.id } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  updateLeadStatus  (quick inline action from the table)
// ─────────────────────────────────────────────────────────────────────────────

export async function updateLeadStatus(
  leadId: string,
  status: string | null,
): Promise<LeadActionResult> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }

  const supabase = createClient()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from('leads') as any)
    .update({ lead_status: status })
    .eq('id', leadId) as { error: { message: string } | null }

  if (error) return { success: false, error: error.message }

  const { logAuditAction } = await import('@/lib/utils/audit')
  await logAuditAction({
    userId: caller.userId,
    action: 'UPDATE',
    entity: 'leads',
    entityId: leadId,
    details: { message: `تم تغيير حالة العميل إلى ${status || 'غير محدد'} عبر لوحة المبيعات` },
  })

  // Only the views that show this lead's status
  revalidatePath('/leads')
  revalidatePath('/leads/board')
  revalidatePath(`/leads/${leadId}`)
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Scope guard for service-role writes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * True when every id is visible to the caller through their own RLS client,
 * i.e. inside their workspace AND their data scope (team / branch / own).
 * Soft-deleted leads stay visible to RLS, so this also covers the recycle bin.
 * Must run before any service-role write that targets leads by id.
 */
async function allLeadsInCallerScope(supabase: any, leadIds: string[]): Promise<boolean> {
  const ids = Array.from(new Set(leadIds.filter((id) => typeof id === 'string' && id.length > 0)))
  if (ids.length === 0) return false
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    const { data, error } = await supabase.from('leads').select('id').in('id', chunk)
    if (error || !data || data.length !== chunk.length) return false
  }
  return true
}

const OUT_OF_SCOPE = 'Forbidden: you cannot change leads outside of your allowed scope.'

// ─────────────────────────────────────────────────────────────────────────────
//  Soft Delete Lead
// ─────────────────────────────────────────────────────────────────────────────

export async function deleteLead(leadId: string): Promise<LeadActionResult> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }

  const supabase = createClient()

  const { data: canDelete } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!canDelete) {
    return { success: false, error: 'Forbidden: insufficient permissions to delete leads.' }
  }
  if (!(await allLeadsInCallerScope(supabase, [leadId]))) {
    return { success: false, error: OUT_OF_SCOPE }
  }

  const adminClient = (await getTenantAdmin()).admin as any

  const { error } = await adminClient
    .from('leads')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', leadId)

  if (error) return { success: false, error: error.message }

  const timeWindow = new Date(Date.now() - 120000).toISOString()
  await adminClient
    .from('sys_audit_logs')
    .update({ user_id: caller.userId, user_name: caller.fullName })
    .eq('record_id', leadId)
    .eq('table_name', 'leads')
    .eq('action', 'UPDATE')
    .gte('created_at', timeWindow)

  revalidatePath('/leads')
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mass Delete Leads (Soft Delete)
// ─────────────────────────────────────────────────────────────────────────────

export async function massDeleteLeads(leadIds: string[]): Promise<LeadActionResult<{ deleted: number }>> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized: please log in.' }

  const supabase = createClient()
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!hasPerm) {
    return { success: false, error: 'Forbidden: you lack the delete_clients permission.' }
  }

  if (!leadIds || leadIds.length === 0) {
    return { success: false, error: 'No leads selected for deletion.' }
  }

  // Verify ownership: users can only delete leads within their scope (which RLS implicitly returns)
  // By querying the leads they want to delete, RLS automatically filters out any they can't access.
  if (!(await allLeadsInCallerScope(supabase, leadIds))) {
    return { success: false, error: 'Forbidden: you cannot delete leads outside of your allowed scope.' }
  }

  // Use service role to bypass RLS because updating deleted_at = NOW() 
  // violates the implicit WITH CHECK (deleted_at IS NULL) for non-admins,
  // causing an RLS violation error in postgres.
  const adminClient = (await getTenantAdmin()).admin as any

  const { data: updatedRows, error } = await adminClient
    .from('leads')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', leadIds)
    .select('id')

  if (error) {
    console.error('[massDeleteLeads] update error:', error)
    return { success: false, error: error.message ?? 'Failed to delete leads.' }
  }

  const deletedCount = updatedRows?.length ?? 0

  if (leadIds && leadIds.length > 0) {
    const timeWindow = new Date(Date.now() - 120000).toISOString()
    await adminClient
      .from('sys_audit_logs')
      .update({ user_id: caller.userId, user_name: caller.fullName })
      .in('record_id', leadIds)
      .eq('table_name', 'leads')
      .eq('action', 'UPDATE')
      .gte('created_at', timeWindow)
  }

  const { logAuditAction } = await import('@/lib/utils/audit')
  await logAuditAction({
    userId: caller.userId,
    action: 'DELETE',
    entity: 'leads',
    details: {
      message: `تم حذف ${deletedCount} عميل جماعياً (في سلة المهملات)`,
      deleted_count: deletedCount,
      lead_ids: leadIds,
      deleted_by_role: caller.role,
    },
  })

  revalidatePath('/leads')
  return { success: true, data: { deleted: deletedCount } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Restore Lead (Admin Only)
// ─────────────────────────────────────────────────────────────────────────────

export async function restoreLead(leadId: string): Promise<LeadActionResult> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }
  const supabase = createClient()
  const { data: canRestore } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!canRestore) return { success: false, error: 'Forbidden' }
  if (!(await allLeadsInCallerScope(supabase, [leadId]))) return { success: false, error: OUT_OF_SCOPE }

  // Service role: restoring (deleted_at -> NULL) is not allowed by the RLS update check
  const adminClient = (await getTenantAdmin()).admin as any

  const { error } = await adminClient
    .from('leads')
    .update({ deleted_at: null })
    .eq('id', leadId)

  if (error) return { success: false, error: error.message }

  revalidatePath('/leads')
  revalidatePath('/settings/recycle-bin')
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mass Restore Leads (Admin Only)
// ─────────────────────────────────────────────────────────────────────────────

export async function massRestoreLeads(leadIds: string[]): Promise<LeadActionResult<{ restored: number }>> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }
  const supabase = createClient()
  const { data: canRestore } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!canRestore) return { success: false, error: 'Forbidden' }

  if (!leadIds || leadIds.length === 0) {
    return { success: false, error: 'No leads selected for restore.' }
  }
  if (!(await allLeadsInCallerScope(supabase, leadIds))) return { success: false, error: OUT_OF_SCOPE }

  const adminClient = (await getTenantAdmin()).admin as any

  const { data: updatedRows, error } = await adminClient
    .from('leads')
    .update({ deleted_at: null })
    .in('id', leadIds)
    .select('id')

  if (error) {
    console.error('[massRestoreLeads] error:', error)
    return { success: false, error: error.message }
  }

  const restoredCount = updatedRows?.length ?? 0

  const { logAuditAction } = await import('@/lib/utils/audit')
  await logAuditAction({
    userId: caller.userId,
    action: 'RESTORE',
    entity: 'leads',
    details: {
      message: `تم استعادة ${restoredCount} عميل جماعياً`,
      restored_count: restoredCount,
      lead_ids: leadIds,
    },
  })

  revalidatePath('/leads')
  revalidatePath('/settings/recycle-bin')
  return { success: true, data: { restored: restoredCount } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Permanent Delete Lead (Admin Only)
// ─────────────────────────────────────────────────────────────────────────────

export async function permanentDeleteLead(leadId: string): Promise<LeadActionResult> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }
  const supabase = createClient()
  const { data: canDelete } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!canDelete) return { success: false, error: 'Forbidden' }
  if (!(await allLeadsInCallerScope(supabase, [leadId]))) return { success: false, error: OUT_OF_SCOPE }

  const adminClient = (await getTenantAdmin()).admin as any

  const { error } = await adminClient
    .from('leads')
    .delete()
    .eq('id', leadId)

  if (error) return { success: false, error: error.message }

  revalidatePath('/settings/recycle-bin')
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mass Permanent Delete Leads (Admin Only)
// ─────────────────────────────────────────────────────────────────────────────

export async function massPermanentDeleteLeads(leadIds: string[]): Promise<LeadActionResult<{ deleted: number }>> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }
  const supabase = createClient()
  const { data: canDelete } = await (supabase.rpc as any)('has_permission', { req_permission: 'delete_clients' })
  if (!canDelete) return { success: false, error: 'Forbidden' }

  if (!leadIds || leadIds.length === 0) {
    return { success: false, error: 'No leads selected for permanent deletion.' }
  }
  if (!(await allLeadsInCallerScope(supabase, leadIds))) return { success: false, error: OUT_OF_SCOPE }

  const adminClient = (await getTenantAdmin()).admin as any

  const { data: deletedRows, error } = await adminClient
    .from('leads')
    .delete()
    .in('id', leadIds)
    .select('id')

  if (error) {
    console.error('[massPermanentDeleteLeads] error:', error)
    return { success: false, error: error.message }
  }

  const deletedCount = deletedRows?.length ?? 0

  const { logAuditAction } = await import('@/lib/utils/audit')
  await logAuditAction({
    userId: caller.userId,
    action: 'PERMANENT_DELETE',
    entity: 'leads',
    details: {
      message: `تم الحذف النهائي لعدد ${deletedCount} عميل جماعياً`,
      deleted_count: deletedCount,
      lead_ids: leadIds,
    },
  })

  revalidatePath('/settings/recycle-bin')
  return { success: true, data: { deleted: deletedCount } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  massTransferLeads  (نقل الملكية الجماعي)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bulk-reassigns ownership of the given lead IDs to `newOwnerId`.
 *
 * Security model:
 *  - Allowed roles: ADMIN, DATA_MANAGER, SALES_SUPERVISOR
 *  - The RLS UPDATE policy enforces that DATA_MANAGERs can only update leads
 *    where owner_id = auth.uid() (their own leads). After the update, the
 *    new owner_id no longer matches auth.uid(), so those leads instantly
 *    disappear from the DATA_MANAGER's SELECT view — enforced by DB RLS.
 *  - ADMIN uses service role to bypass RLS (can transfer any lead).
 *
 * @param leadIds    Array of lead UUIDs to transfer.
 * @param newOwnerId UUID of the new owner (must be an active profile).
 */
export async function massTransferLeads(
  leadIds: string[],
  newOwnerId: string,
): Promise<LeadActionResult<{ transferred: number }>> {
  // ── 1. Auth check ──────────────────────────────────────────────────────────
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized: please log in.' }

  const supabase = createClient()
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'transfer_leads' })
  if (!hasPerm) {
    return { success: false, error: 'Forbidden: insufficient permissions for mass transfer.' }
  }

  // ── 2. Validate inputs ─────────────────────────────────────────────────────
  if (!leadIds || leadIds.length === 0) {
    return { success: false, error: 'No leads selected for transfer.' }
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(newOwnerId)) {
    return { success: false, error: 'Invalid new owner ID.' }
  }

  const invalidIds = leadIds.filter((id) => !uuidRegex.test(id))
  if (invalidIds.length > 0) {
    return { success: false, error: `${invalidIds.length} invalid lead ID(s) detected.` }
  }

  // ── 3. Verify new owner exists in profiles ─────────────────────────────────
  const { data: newOwnerProfile, error: ownerErr } = await (supabase
    .from('profiles')
    .select('id, full_name, role')
    .eq('id', newOwnerId)
    .single() as any) as { data: { id: string; full_name: string; role: AppRole } | null; error: any }

  if (ownerErr || !newOwnerProfile) {
    return { success: false, error: 'New owner not found. Please select a valid employee.' }
  }

  // ── 4. Perform bulk UPDATE ─────────────────────────────────────────────────
  const adminClient = (await getTenantAdmin()).admin as any

  let query = adminClient
    .from('leads')
    .update({ owner_id: newOwnerId, is_read: false })
    .in('id', leadIds)

  // Enforce ownership checks manually since we are using adminClient
  // Only transfer leads that are within the caller's allowed scope
  const { data: verifyData, error: verifyErr } = await supabase
    .from('leads')
    .select('id')
    .in('id', leadIds)
    
  if (verifyErr || !verifyData || verifyData.length !== leadIds.length) {
    return { success: false, error: 'Forbidden: you cannot transfer leads outside of your allowed scope.' }
  }

  const { error: updateErr } = await query

  if (updateErr) {
    console.error('[massTransferLeads] update error:', updateErr)
    return { success: false, error: updateErr.message ?? 'Failed to transfer leads.' }
  }

  // Fix: Since we used adminClient, the Postgres trigger recorded user_id as NULL 
  // We must explicitly set it to the caller's ID.
  const updatedIds = leadIds;

  if (updatedIds && updatedIds.length > 0) {
    const timeWindow = new Date(Date.now() - 120000).toISOString()
    await adminClient
      .from('sys_audit_logs')
      .update({ user_id: caller.userId, user_name: caller.fullName })
      .in('record_id', updatedIds)
      .eq('table_name', 'leads')
      .eq('action', 'UPDATE')
      .gte('created_at', timeWindow)
  }

  const transferredCount = leadIds.length

  // ── 5. Log the transfer to the app-level audit_logs ───────────────────────
  const { logAuditAction } = await import('@/lib/utils/audit')
  await logAuditAction({
    userId: caller.userId,
    action: 'MASS_TRANSFER',
    entity: 'leads',
    details: {
      message: `تم نقل ملكية ${transferredCount} عميل إلى الموظف ${newOwnerProfile.full_name}`,
      transferred_count: transferredCount,
      new_owner_id: newOwnerId,
      new_owner_name: newOwnerProfile.full_name,
      lead_ids: leadIds,
      transferred_by_role: caller.role,
    },
  })

  // ── 5.5 Create Real-time Notification for the new owner ────────────────────
  if (transferredCount > 0) {
    const todayStr = new Date().toISOString().split('T')[0]
    await createNotification(
      newOwnerId,
      'تم تعيين عملاء جدد',
      `تم تعيين ${transferredCount} عملاء جدد إليك من قبل الإدارة.`,
      'ASSIGNMENT',
      `/leads?unread=true&transfer_date=${todayStr}`
    )
  }

  // ── 6. Revalidate the leads page so the UI refresh picks up RLS changes ────
  revalidatePath('/leads')

  return { success: true, data: { transferred: transferredCount } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  transferAllLeadsFromTo (نقل كافة عملاء موظف لآخر)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Transfers all leads from one owner to another.
 * Used in settings for bulk administrative reassignments.
 * Requires ADMIN role.
 */
export async function transferAllLeadsFromTo(
  fromOwnerId: string,
  toOwnerId: string
): Promise<LeadActionResult<{ transferred: number }>> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized: please log in.' }

  if (caller.role !== 'ADMIN' && caller.role !== 'DATA_MANAGER') {
    return { success: false, error: 'Forbidden: only ADMIN or DATA_MANAGER can perform global mass transfer.' }
  }

  if (caller.role === 'DATA_MANAGER' && fromOwnerId !== caller.userId) {
    return { success: false, error: 'Forbidden: Data managers can only transfer their own leads.' }
  }

  if (!fromOwnerId || !toOwnerId || fromOwnerId === toOwnerId) {
    return { success: false, error: 'Invalid owner IDs.' }
  }

  // Use service role to bypass RLS for this administrative action
  const adminClient = (await getTenantAdmin()).admin as any

  const { data, error } = await adminClient
    .from('leads')
    .update({ owner_id: toOwnerId, is_read: false, updated_at: new Date().toISOString() })
    .eq('owner_id', fromOwnerId)
    .select('id')

  if (error) {
    console.error('[transferAllLeadsFromTo] update error:', error)
    return { success: false, error: 'Database update failed.' }
  }

  const count = data?.length || 0

  if (count > 0) {
    // Fix: explicitly set user_id for the Postgres trigger generated logs
    const timeWindow = new Date(Date.now() - 120000).toISOString()
    const updatedIds = data.map((d: { id: string }) => d.id)
    await adminClient
      .from('sys_audit_logs')
      .update({ user_id: caller.userId, user_name: caller.fullName })
      .in('record_id', updatedIds)
      .eq('table_name', 'leads')
      .eq('action', 'UPDATE')
      .gte('created_at', timeWindow)

    // Log audit action
    const { logAuditAction } = await import('@/lib/utils/audit')
    await logAuditAction({
      userId: caller.userId,
      action: 'MASS_TRANSFER',
      entity: 'leads',
      details: {
        message: `تم نقل ${count} عميل من موظف لآخر بشكل شامل`,
        from_owner_id: fromOwnerId,
        to_owner_id: toOwnerId,
        count
      }
    })

    // Create Notification
    const todayStr = new Date().toISOString().split('T')[0]
    await createNotification(
      toOwnerId,
      'تم نقل جميع العملاء إليك',
      `تم نقل ${count} عملاء إليك من موظف آخر بواسطة الإدارة.`,
      'ASSIGNMENT',
      `/leads?unread=true&transfer_date=${todayStr}`
    )
  }

  revalidatePath('/leads')
  revalidatePath('/settings/mass-transfer')
  revalidatePath('/settings/team')

  return { success: true, data: { transferred: count } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  markLeadAsRead
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Marks a lead as read by updating is_read = true.
 */
export async function markLeadAsRead(leadId: string): Promise<LeadActionResult> {
  const caller = await getCallerProfile()
  if (!caller) return { success: false, error: 'Unauthorized' }

  const supabase = createClient()

  // We intentionally do not throw if this fails, we just want to best-effort mark it
  // But we return error if we want the UI to know
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.from('leads') as any)
    .update({ is_read: true })
    .eq('id', leadId)

  if (error) return { success: false, error: error.message }

  // We don't necessarily revalidatePath('/leads') here because we do optimistic updates on the client
  // and we don't want to cause full page refreshes every time a lead is clicked, but we can do it 
  // if strict consistency is needed. For now, no revalidatePath to keep it fast.
  return { success: true, data: undefined }
}
