import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Lock, ShieldCheck, LogOut, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { logOut } from '@/app/actions/auth'
import PlanRequestPanel from '@/components/billing/PlanRequestPanel'
import Logo from '@/components/brand/Logo'
import {
  fetchMySubscription,
  fetchPlans,
  formatDate,
  paymentInstructions,
  type MySubscription,
} from '@/lib/billing/subscription'

export const metadata = { title: 'الاشتراك متوقف' }
export const dynamic = 'force-dynamic'

function reasonFor(sub: MySubscription | null): { title: string; body: string } {
  if (!sub) {
    return {
      title: 'حسابك غير مرتبط بمساحة عمل',
      body: 'تواصل مع مدير شركتك ليضيفك من جديد، أو سجّل شركة جديدة.',
    }
  }
  switch (sub.status) {
    case 'trial':
      return {
        title: 'انتهت الفترة التجريبية',
        body: `انتهت التجربة المجانية لـ «${sub.tenant_name}» في ${formatDate(sub.trial_ends_at)}.`,
      }
    case 'suspended':
      return {
        title: 'تم إيقاف حساب الشركة مؤقتاً',
        body: `حساب «${sub.tenant_name}» موقوف حالياً لحين تجديد الاشتراك.`,
      }
    case 'cancelled':
      return {
        title: 'تم إلغاء الاشتراك',
        body: `اشتراك «${sub.tenant_name}» ملغى. يمكنك إعادة تفعيله في أي وقت.`,
      }
    default:
      return { title: 'الحساب غير متاح حالياً', body: `حساب «${sub.tenant_name}» غير متاح حالياً.` }
  }
}

export default async function LockedPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const sub = await fetchMySubscription(supabase)
  // Access is back (e.g. platform admin just activated the plan) -> into the app.
  if (sub?.has_access) redirect('/')

  const { data: isPlatformAdmin } = await supabase.rpc('is_platform_admin')
  const reason = reasonFor(sub)
  const isAdmin = Boolean(sub?.is_tenant_admin)
  const plans = isAdmin ? await fetchPlans(supabase) : []

  return (
    <main className="min-h-screen bg-canvas px-4 py-10" dir="rtl">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <Logo size="sm" />
          <div className="flex items-center gap-2">
          {isPlatformAdmin === true && (
            <Link prefetch={false}
              href="/super-admin"
              className="rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white hover:bg-primary-solid-hover"
            >
              لوحة المنصة
            </Link>
          )}
          <form action={logOut}>
            <button
              type="submit"
              className="flex items-center gap-2 rounded-xl border border-line px-4 py-2 text-sm text-zinc-700 transition hover:border-red-500/50 hover:text-red-700"
            >
              <LogOut size={16} />
              تسجيل الخروج
            </button>
          </form>
          </div>
        </div>

        {/* Reason card */}
        <section className="rounded-3xl border border-primary-border bg-surface p-8 text-center shadow-2xl shadow-zinc-900/10">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft ring-2 ring-primary/30">
            <Lock size={26} className="text-primary-ink" />
          </div>
          <h1 className="mb-2 text-2xl font-extrabold text-ink">{reason.title}</h1>
          <p className="mb-4 text-zinc-700">{reason.body}</p>
          <p className="mx-auto flex max-w-md items-center justify-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-2 text-sm text-emerald-700">
            <ShieldCheck size={16} />
            جميع بياناتك محفوظة بالكامل، وستعود كما هي فور تفعيل الاشتراك.
          </p>
        </section>

        {/* Admin: renew / upgrade. Employee: ask your manager. */}
        {sub && isAdmin ? (
          <section className="space-y-4">
            <h2 className="text-center text-lg font-bold text-ink">اختر باقتك وجدّد الاشتراك</h2>
            <PlanRequestPanel
              plans={plans}
              currentPlanId={sub.plan_id}
              currentStatus={sub.status}
              pendingRequest={sub.pending_request}
              instructions={paymentInstructions()}
              contactUrl={process.env.NEXT_PUBLIC_SALES_CONTACT_URL || null}
            />
          </section>
        ) : (
          <section className="mx-auto max-w-md rounded-2xl border border-line bg-surface p-6 text-center">
            <UserRound size={28} className="mx-auto mb-3 text-muted" />
            <p className="text-ink">
              {sub
                ? 'يرجى التواصل مع مدير الشركة لتجديد الاشتراك، وستتمكن من الدخول فور التجديد.'
                : 'إن كنت ترى أن هذا خطأ، تواصل مع مدير الشركة.'}
            </p>
          </section>
        )}
      </div>
    </main>
  )
}
