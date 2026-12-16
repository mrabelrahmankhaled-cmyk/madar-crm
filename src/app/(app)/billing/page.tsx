import { redirect } from 'next/navigation'
import { CreditCard, Users, CalendarClock, Sparkles, MessageCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import PlanRequestPanel from '@/components/billing/PlanRequestPanel'
import {
  METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  STATUS_LABELS,
  fetchMySubscription,
  fetchPlans,
  formatDate,
  formatPrice,
  paymentInstructions,
  daysLabel,
  daysRemaining,
} from '@/lib/billing/subscription'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

export const metadata = { title: 'الاشتراك والفوترة' }
export const dynamic = 'force-dynamic'

const STATUS_STYLES: Record<string, string> = {
  trial: 'bg-sky-500/15 text-sky-700',
  active: 'bg-emerald-500/15 text-emerald-700',
  past_due: 'bg-amber-500/15 text-amber-700',
  suspended: 'bg-red-500/15 text-red-700',
  cancelled: 'bg-zinc-500/15 text-zinc-700',
}

export default async function BillingPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const sub = await fetchMySubscription(supabase)
  if (!sub) redirect('/locked')

  if (!sub.is_tenant_admin) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center" dir="rtl">
        <CreditCard size={32} className="mx-auto mb-3 text-zinc-500" />
        <h1 className="mb-2 text-xl font-bold text-ink">الاشتراك والفوترة</h1>
        <p className="text-muted">هذه الصفحة متاحة لمدير الشركة فقط.</p>
      </div>
    )
  }

  const [plans, { data: payments }, { data: aiUsageData }, { data: waAddon }] = await Promise.all([
    fetchPlans(supabase),
    supabase
      .from('payment_records')
      .select('id, plan_id, billing_cycle, amount, currency, method, reference, status, rejection_reason, created_at, period_end')
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_my_ai_usage'),
    supabase.rpc('my_whatsapp_addon'),
  ])
  const wa = {
    enabled: !!waAddon?.enabled,
    max: Number(waAddon?.max_numbers ?? 0),
    used: Number(waAddon?.used_numbers ?? 0),
  }
  const salesContact = process.env.NEXT_PUBLIC_SALES_CONTACT_URL?.trim() || null
  const aiRow = Array.isArray(aiUsageData) ? aiUsageData[0] : aiUsageData
  const aiUsed = Number(aiRow?.used) || 0
  const aiLimit: number | null = aiRow?.monthly_limit == null ? null : Number(aiRow.monthly_limit)
  const planName = (id: string) => plans.find((p) => p.id === id)?.name_ar ?? id

  const seatPct = Math.min(100, Math.round((sub.seats_used / Math.max(1, sub.seat_limit)) * 100))
  const atLimit = sub.seats_used >= sub.seat_limit
  const endLabel =
    sub.status === 'trial'
      ? `تنتهي التجربة في ${formatDate(sub.trial_ends_at)}`
      : sub.current_period_end
        ? `${sub.status === 'past_due' ? 'انتهت الفترة المدفوعة في' : 'تتجدد في'} ${formatDate(sub.current_period_end)}`
        : null

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-8" dir="rtl">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">الاشتراك والفوترة</h1>
        <p className="mt-1 text-sm text-muted">باقتك الحالية، استهلاك المستخدمين، وطلبات التجديد والترقية.</p>
      </div>

      {/* Current subscription */}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted"><CreditCard size={16} /> الباقة الحالية</p>
          <p className="text-xl font-bold text-ink">{sub.plan_name_ar ?? sub.plan_id}</p>
          <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[sub.status] ?? ''}`}>
            {STATUS_LABELS[sub.status] ?? sub.status}
            {sub.billing_cycle && sub.status !== 'trial' ? ` · ${sub.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'}` : ''}
          </span>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted"><Users size={16} /> المستخدمون</p>
          <p className="text-xl font-bold text-ink">
            {sub.seats_used.toLocaleString(APP_LOCALE)} / {sub.seat_limit.toLocaleString(APP_LOCALE)} موظف
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100">
            <div
              className={`h-full rounded-full ${atLimit ? 'bg-red-500' : seatPct >= 80 ? 'bg-amber-400' : 'bg-primary'}`}
              style={{ width: `${seatPct}%` }}
            />
          </div>
          {atLimit && <p className="mt-2 text-xs text-red-700">بلغت الحد الأقصى. رقِّ الباقة لإضافة موظفين.</p>}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted"><CalendarClock size={16} /> المدة</p>
          <p className="text-xl font-bold text-ink">
            {daysRemaining(sub) !== null ? `متبقٍ ${daysLabel(daysRemaining(sub)!)}` : '—'}
          </p>
          {endLabel && <p className="mt-2 text-xs text-muted">{endLabel}</p>}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5" data-testid="ai-usage-card">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted"><Sparkles size={16} /> المساعد الذكي</p>
          <p className="text-xl font-bold text-ink">
            {aiLimit == null
              ? `${aiUsed.toLocaleString(APP_LOCALE)} طلب`
              : `${aiUsed.toLocaleString(APP_LOCALE)} / ${aiLimit.toLocaleString(APP_LOCALE)} طلب`}
          </p>
          {aiLimit != null && aiLimit > 0 && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100">
              <div className={`h-full rounded-full ${aiUsed >= aiLimit ? 'bg-red-500' : 'bg-primary'}`} style={{ width: `${Math.min(100, Math.round((aiUsed / aiLimit) * 100))}%` }} />
            </div>
          )}
          <p className="mt-2 text-xs text-muted">{aiLimit == null ? 'بلا حد شهري في باقتك.' : 'يتجدد الرصيد أول كل شهر.'}</p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5" data-testid="whatsapp-addon-card">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted"><MessageCircle size={16} /> باقة واتساب</p>
          {wa.enabled ? (
            <>
              <p className="text-xl font-bold text-ink">{wa.used.toLocaleString(APP_LOCALE)} / {wa.max.toLocaleString(APP_LOCALE)} {wa.max === 1 ? 'رقم' : 'أرقام'}</p>
              <span className="mt-2 inline-block rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">مفعّلة</span>
              {wa.used >= wa.max && <p className="mt-2 text-xs text-amber-800">وصلت للحد الأقصى. تواصل معنا لزيادة عدد الأرقام.</p>}
            </>
          ) : (
            <>
              <p className="text-xl font-bold text-ink">غير مفعّلة</p>
              <p className="mt-2 text-xs text-muted">ميزة مدفوعة لربط أرقام واتساب الرسمية وصندوق المحادثات.</p>
              {salesContact && <a href={salesContact} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-semibold text-emerald-700 underline">تواصل معنا للتفعيل</a>}
            </>
          )}
        </div>
      </section>

      {/* Plans + request */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-ink">الباقات</h2>
        <PlanRequestPanel
          plans={plans}
          currentPlanId={sub.plan_id}
          currentStatus={sub.status}
          pendingRequest={sub.pending_request}
          instructions={paymentInstructions()}
          contactUrl={process.env.NEXT_PUBLIC_SALES_CONTACT_URL || null}
        />
      </section>

      {/* History */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">سجل الطلبات والمدفوعات</h2>
        {payments && payments.length > 0 ? (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">التاريخ</th>
                  <th className="px-4 py-3 text-start font-medium">الباقة</th>
                  <th className="px-4 py-3 text-start font-medium">المبلغ</th>
                  <th className="px-4 py-3 text-start font-medium">الطريقة</th>
                  <th className="px-4 py-3 text-start font-medium">المرجع</th>
                  <th className="px-4 py-3 text-start font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-ink">
                {payments.map((p: any) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">{formatDate(p.created_at)}</td>
                    <td className="px-4 py-3">
                      {planName(p.plan_id)} · {p.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'}
                    </td>
                    <td className="px-4 py-3">{p.amount == null ? '—' : formatPrice(p.amount, p.currency)}</td>
                    <td className="px-4 py-3">{METHOD_LABELS[p.method] ?? p.method}</td>
                    <td className="px-4 py-3 font-mono text-xs" dir="ltr">{p.reference || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={p.status === 'rejected' ? 'text-red-700' : p.status === 'confirmed' ? 'text-emerald-700' : 'text-amber-700'}>
                        {PAYMENT_STATUS_LABELS[p.status] ?? p.status}
                      </span>
                      {p.status === 'rejected' && p.rejection_reason && (
                        <p className="mt-0.5 text-xs text-muted">السبب: {p.rejection_reason}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-zinc-500">
            لا توجد طلبات أو مدفوعات بعد.
          </p>
        )}
      </section>
    </div>
  )
}
