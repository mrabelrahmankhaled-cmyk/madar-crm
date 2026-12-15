import { APP_LOCALE, APP_TIME_ZONE, calendarDaysUntil } from '@/lib/format/locale'
/**
 * Shared billing helpers (safe to import from server and client components).
 */

export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'

/** Row returned by the get_my_subscription() RPC. */
export interface MySubscription {
  tenant_id: string
  tenant_name: string
  status: SubscriptionStatus
  has_access: boolean
  plan_id: string
  plan_name_ar: string | null
  billing_cycle: 'monthly' | 'yearly' | null
  trial_ends_at: string | null
  current_period_end: string | null
  days_left: number | null
  seats_used: number
  seat_limit: number
  is_tenant_admin: boolean
  pending_request: boolean
}

export interface Plan {
  id: string
  name_ar: string
  name_en: string
  seat_limit: number
  price_monthly: number | string | null
  price_yearly: number | string | null
  currency: string
  is_public: boolean
  sort_order: number
  /** AI requests per month; null = unlimited */
  ai_monthly_limit?: number | null
}

export type BillingCycle = 'monthly' | 'yearly'

/** Fetches the caller's subscription (works even when the workspace is locked). */
export async function fetchMySubscription(supabase: any): Promise<MySubscription | null> {
  const { data, error } = await supabase.rpc('get_my_subscription')
  if (error || !data) return null
  const row = Array.isArray(data) ? data[0] : data
  return (row as MySubscription) ?? null
}

/** Public plans (+ the caller's own plan), ordered for display. */
export async function fetchPlans(supabase: any): Promise<Plan[]> {
  const { data } = await supabase
    .from('plans')
    .select('id, name_ar, name_en, seat_limit, price_monthly, price_yearly, currency, is_public, sort_order, ai_monthly_limit')
    .order('sort_order', { ascending: true })
  return (data as Plan[]) ?? []
}

export const CONTACT_US_LABEL = 'تواصل معنا'

/** Unicode "isolate" marks: keep "$79" intact inside right-to-left Arabic text. */
const LTR_ISOLATE = (text: string) => `\u2066${text}\u2069`

/**
 * Formats an amount of money:
 *  - USD -> "$79", "$1,490", "$124.17" (Latin digits, $ before the number)
 *  - EGP -> "١٬٥٠٠ ج.م." (Arabic locale)
 *  - other codes -> "SAR 300"
 * Whole amounts show no decimals; fractional amounts show 2.
 */
export function formatMoney(value: number | string, currency = 'USD'): string {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '—'
  const code = (currency || 'USD').toUpperCase()
  const fraction = Number.isInteger(n) ? 0 : 2
  try {
    if (code === 'EGP') {
      return new Intl.NumberFormat(APP_LOCALE, {
        style: 'currency', currency: 'EGP', minimumFractionDigits: fraction, maximumFractionDigits: fraction,
      }).format(n)
    }
    return LTR_ISOLATE(
      new Intl.NumberFormat('en-US', {
        style: 'currency', currency: code, currencyDisplay: code === 'USD' ? 'narrowSymbol' : 'code',
        minimumFractionDigits: fraction, maximumFractionDigits: fraction,
      }).format(n),
    )
  } catch {
    return LTR_ISOLATE(`${n.toFixed(fraction)} ${code}`)
  }
}

/**
 * Formats a plan price. NULL / empty / non-numeric / zero prices (not set yet
 * in the database) render as "تواصل معنا" - never 0 or NaN.
 */
export function formatPrice(value: number | string | null | undefined, currency = 'USD'): string {
  if (value === null || value === undefined || value === '') return CONTACT_US_LABEL
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return CONTACT_US_LABEL
  return formatMoney(n, currency)
}

/** Human label for a currency code (used in forms). */
export const CURRENCY_LABELS: Record<string, string> = {
  USD: 'دولار أمريكي ($)',
  EGP: 'جنيه مصري (ج.م)',
  SAR: 'ريال سعودي',
  AED: 'درهم إماراتي',
}

export function priceFor(plan: Plan, cycle: BillingCycle) {
  return cycle === 'yearly' ? plan.price_yearly : plan.price_monthly
}

export function hasPrice(value: number | string | null | undefined): boolean {
  if (value === null || value === undefined || value === '') return false
  const n = Number(value)
  return Number.isFinite(n) && n > 0
}

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trial: 'فترة تجريبية',
  active: 'نشط',
  past_due: 'متأخر السداد',
  suspended: 'موقوف',
  cancelled: 'ملغي',
}

export const METHOD_LABELS: Record<string, string> = {
  instapay: 'إنستاباي',
  bank_transfer: 'تحويل بنكي',
  cash: 'نقداً',
  online: 'دفع أونلاين',
  other: 'أخرى',
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'قيد المراجعة',
  confirmed: 'تم التأكيد',
  rejected: 'مرفوض',
}

/**
 * Transfer instructions shown before the reference field. Set
 * NEXT_PUBLIC_PAYMENT_INSTRUCTIONS (multi-line; use \n for new lines).
 */
export function paymentInstructions(): string | null {
  const raw = process.env.NEXT_PUBLIC_PAYMENT_INSTRUCTIONS
  if (!raw || !raw.trim()) return null
  return raw.replace(/\\n/g, '\n').trim()
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, year: 'numeric', month: 'long', day: 'numeric' })
}

/**
 * Calendar days left in the current trial / paid period, counted in the app
 * time zone (a period ending tomorrow = 1, whatever the time of day).
 */
export function daysRemaining(sub: Pick<MySubscription, 'status' | 'trial_ends_at' | 'current_period_end'>): number | null {
  const end = sub.status === 'trial' ? sub.trial_ends_at : sub.current_period_end
  if (!end) return null
  return Math.max(0, calendarDaysUntil(end))
}

/** Arabic day count: يوم واحد / يومين / ٣ أيام / ١٥ يوم */
export function daysLabel(n: number): string {
  if (n <= 0) return 'أقل من يوم'
  if (n === 1) return 'يوم واحد'
  if (n === 2) return 'يومان'
  const num = n.toLocaleString(APP_LOCALE)
  return n <= 10 ? `${num} أيام` : `${num} يوماً`
}
