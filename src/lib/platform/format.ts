import { calendarDaysUntil } from '@/lib/format/locale'
/** Helpers shared by the /super-admin UI (client-safe). */

/**
 * wa.me link for a stored phone. Numbers saved with a country code work as-is;
 * Egyptian local numbers (01xxxxxxxxx) get the 20 prefix. Returns null when the
 * number is unusable.
 */
export function waLink(phone: string | null | undefined, text?: string): string | null {
  if (!phone) return null
  let digits = phone.replace(/\D/g, '').replace(/^00/, '')
  if (/^01\d{9}$/.test(digits)) digits = `2${digits}`
  if (digits.length < 8 || digits.length > 15) return null
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

export const PLAN_NAMES: Record<string, string> = {
  trial: 'تجربة مجانية',
  starter: 'الأساسية',
  growth: 'النمو',
  business: 'الأعمال',
  internal: 'داخلي',
}

export const ACTION_LABELS: Record<string, string> = {
  activate_plan: 'تفعيل / تغيير باقة',
  reject_payment: 'رفض طلب دفع',
  extend_trial: 'تمديد التجربة',
  set_status: 'تغيير حالة الحساب',
  set_seat_override: 'تعديل حد الموظفين',
}

export interface TenantRow {
  id: string
  name: string
  status: string
  plan: string
  billing_cycle: string | null
  trial_ends_at: string | null
  current_period_end: string | null
  seats_used: number
  seat_limit: number
  seat_limit_override: number | null
  leads_count: number
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  pending_payments: number
  created_at: string
  whatsapp_addon_enabled: boolean
  max_whatsapp_numbers: number
  whatsapp_numbers_used: number
}

export interface PaymentRow {
  id: string
  tenant_id: string
  tenant_name: string
  tenant_status: string
  current_plan: string
  plan_id: string
  billing_cycle: 'monthly' | 'yearly'
  amount: number | string | null
  currency: string
  method: string
  reference: string | null
  notes: string | null
  status: string
  rejection_reason: string | null
  period_end: string | null
  requested_by_name: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  created_at: string
  confirmed_at: string | null
}

/** The date that matters for a tenant: trial end, or paid period end. */
export function tenantEndDate(t: Pick<TenantRow, 'status' | 'trial_ends_at' | 'current_period_end'>): string | null {
  return t.status === 'trial' ? t.trial_ends_at : t.current_period_end
}

export function endsWithinDays(t: Pick<TenantRow, 'status' | 'trial_ends_at' | 'current_period_end'>, days: number): boolean {
  const end = tenantEndDate(t)
  if (!end) return false
  if (new Date(end).getTime() < Date.now()) return false
  return calendarDaysUntil(end) <= days
}
