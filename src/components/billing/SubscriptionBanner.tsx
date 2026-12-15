import Link from 'next/link'
import { AlertTriangle, Clock } from 'lucide-react'
import { daysLabel, daysRemaining, type MySubscription } from '@/lib/billing/subscription'

/** Days before trial end at which the admin starts seeing the banner. */
export const TRIAL_WARNING_DAYS = 5

/**
 * Shown to the WORKSPACE ADMIN only:
 *  - trial with <= 5 days left
 *  - past_due (paid period ended, still in grace)
 * Employees never see it.
 */
export default function SubscriptionBanner({ sub }: { sub: MySubscription | null }) {
  if (!sub || !sub.is_tenant_admin) return null

  const days = daysRemaining(sub) ?? 0
  let message: string | null = null
  let tone: 'warn' | 'danger' = 'warn'

  if (sub.status === 'trial' && daysRemaining(sub) !== null && days <= TRIAL_WARNING_DAYS) {
    message =
      days <= 0
        ? 'تنتهي الفترة التجريبية اليوم.'
        : `متبقٍ ${daysLabel(days)} على انتهاء الفترة التجريبية.`
    tone = days <= 2 ? 'danger' : 'warn'
  } else if (sub.status === 'past_due') {
    message = 'انتهت فترة الاشتراك المدفوعة. جدّد الاشتراك لتجنّب إيقاف الحساب.'
    tone = 'danger'
  }

  if (!message) return null

  const cls =
    tone === 'danger'
      ? 'border-red-500/30 bg-red-500/10 text-red-700'
      : 'border-amber-500/30 bg-amber-500/10 text-amber-700'

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 text-sm ${cls}`} dir="rtl" role="status">
      <p className="flex items-center gap-2">
        {tone === 'danger' ? <AlertTriangle size={16} /> : <Clock size={16} />}
        {message}
        {sub.pending_request && <span className="text-xs opacity-80">(طلبك قيد المراجعة)</span>}
      </p>
      <Link prefetch={false}
        href="/billing"
        className="rounded-lg bg-primary-solid px-4 py-1.5 text-xs font-bold text-white transition hover:bg-primary-solid-hover"
      >
        اشترك الآن
      </Link>
    </div>
  )
}
