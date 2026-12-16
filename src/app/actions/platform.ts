'use server'

import { endOfDayInAppTz } from '@/lib/format/locale'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { platformClientOrNull } from '@/lib/platform/server'

/**
 * Platform-admin actions. Each one:
 *  1. re-checks is_platform_admin() with the caller's session,
 *  2. calls a SECURITY DEFINER RPC that checks it AGAIN in the database and
 *     writes platform_audit_log.
 */
export type PlatformResult = { success: true } | { success: false; error: string }

const uuid = z.string().uuid()
const DENIED: PlatformResult = { success: false, error: 'غير مصرح.' }

function done(): PlatformResult {
  revalidatePath('/super-admin', 'layout')
  return { success: true }
}

function fail(prefix: string, message: string): PlatformResult {
  console.error(`[platform:${prefix}]`, message)
  if (/platform admin only/i.test(message)) return DENIED
  if (/not a pending request|no pending payment/i.test(message)) {
    return { success: false, error: 'تمت معالجة هذا الطلب مسبقاً أو استُبدل بطلب أحدث. حدّث الصفحة.' }
  }
  return { success: false, error: 'تعذّر تنفيذ العملية. حاول مرة أخرى.' }
}

const activateSchema = z.object({
  tenantId: uuid,
  planId: z.enum(['starter', 'growth', 'business']),
  billingCycle: z.enum(['monthly', 'yearly']),
  amount: z.number().nonnegative().max(10_000_000).nullable(),
  method: z.enum(['bank_transfer', 'instapay', 'cash', 'other']),
  reference: z.string().trim().max(200).optional(),
  periodEnd: z.string().optional(), // yyyy-mm-dd; empty = +1 month / +1 year
  paymentId: uuid.optional(),       // confirm a pending request
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(), // currency actually paid
})

export async function activatePlan(raw: z.infer<typeof activateSchema>): Promise<PlatformResult> {
  const parsed = activateSchema.safeParse(raw)
  if (!parsed.success) return { success: false, error: 'يرجى مراجعة بيانات التفعيل.' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const d = parsed.data
  let periodEnd: string | null = null
  if (d.periodEnd) {
    // End of the chosen day in the app time zone (not the server's UTC clock)
    const iso = endOfDayInAppTz(d.periodEnd)
    if (!iso || new Date(iso).getTime() < Date.now()) {
      return { success: false, error: 'يجب أن يكون تاريخ نهاية الفترة في المستقبل.' }
    }
    periodEnd = iso
  }
  const { error } = await supabase.rpc('admin_activate_plan', {
    p_tenant_id: d.tenantId,
    p_plan_id: d.planId,
    p_billing_cycle: d.billingCycle,
    p_period_end: periodEnd,
    p_amount: d.amount,
    p_method: d.method,
    p_reference: d.reference || null,
    p_payment_id: d.paymentId ?? null,
    p_currency: d.currency ?? null,
  })
  return error ? fail('activate', error.message) : done()
}

export async function rejectPayment(paymentId: string, reason: string): Promise<PlatformResult> {
  const parsed = z.object({ paymentId: uuid, reason: z.string().trim().min(3).max(500) }).safeParse({ paymentId, reason })
  if (!parsed.success) return { success: false, error: 'اكتب سبب الرفض (3 أحرف على الأقل).' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const { error } = await supabase.rpc('admin_reject_payment', {
    p_payment_id: parsed.data.paymentId,
    p_reason: parsed.data.reason,
  })
  return error ? fail('reject', error.message) : done()
}

export async function extendTrial(tenantId: string, days: number): Promise<PlatformResult> {
  const parsed = z.object({ tenantId: uuid, days: z.number().int().min(1).max(90) }).safeParse({ tenantId, days })
  if (!parsed.success) return { success: false, error: 'يجب أن يكون عدد الأيام بين 1 و90.' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const { error } = await supabase.rpc('admin_extend_trial', { p_tenant_id: tenantId, p_days: days })
  return error ? fail('extend', error.message) : done()
}

export async function setSeatOverride(tenantId: string, seats: number | null): Promise<PlatformResult> {
  const parsed = z
    .object({ tenantId: uuid, seats: z.number().int().min(1).max(10_000).nullable() })
    .safeParse({ tenantId, seats })
  if (!parsed.success) return { success: false, error: 'يجب أن يكون عدد الموظفين بين 1 و10000.' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const { error } = await supabase.rpc('admin_set_seat_override', { p_tenant_id: tenantId, p_seats: seats })
  return error ? fail('seats', error.message) : done()
}

export async function setTenantStatus(
  tenantId: string,
  status: 'active' | 'past_due' | 'suspended' | 'cancelled',
  reason?: string,
): Promise<PlatformResult> {
  const parsed = z
    .object({
      tenantId: uuid,
      status: z.enum(['active', 'past_due', 'suspended', 'cancelled']),
      reason: z.string().trim().max(500).optional(),
    })
    .safeParse({ tenantId, status, reason })
  if (!parsed.success) return { success: false, error: 'حالة غير صحيحة.' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const { error } = await supabase.rpc('admin_set_tenant_status', {
    p_tenant_id: tenantId,
    p_status: status,
    p_reason: reason || null,
  })
  return error ? fail('status', error.message) : done()
}

/** Paid WhatsApp add-on of a workspace (logged in platform_audit_log and the workspace's sys_audit_logs). */
export async function setWhatsAppAddon(tenantId: string, enabled: boolean, maxNumbers: number): Promise<PlatformResult> {
  const parsed = z
    .object({ tenantId: uuid, enabled: z.boolean(), maxNumbers: z.number().int().min(0).max(100) })
    .safeParse({ tenantId, enabled, maxNumbers })
  if (!parsed.success) return { success: false, error: 'يجب أن يكون عدد الأرقام بين 0 و100.' }
  const supabase = await platformClientOrNull()
  if (!supabase) return DENIED
  const { error } = await supabase.rpc('admin_set_whatsapp_addon', {
    p_tenant_id: tenantId,
    p_enabled: enabled,
    p_max_numbers: maxNumbers,
  })
  return error ? fail('whatsapp', error.message) : done()
}
