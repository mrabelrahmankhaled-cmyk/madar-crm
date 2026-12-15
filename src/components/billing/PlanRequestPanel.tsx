'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Users, X, Loader2, Info, CheckCircle2, Clock } from 'lucide-react'
import { requestPlanChange, type PlanRequestInput } from '@/app/actions/billing'
import {
  type BillingCycle,
  type Plan,
  formatMoney,
  formatPrice,
  hasPrice,
  priceFor,
} from '@/lib/billing/subscription'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

/** Yearly saving vs paying monthly for 12 months (0 when not applicable). */
function yearlySaving(plan: Plan): number {
  if (!hasPrice(plan.price_monthly) || !hasPrice(plan.price_yearly)) return 0
  const saving = Number(plan.price_monthly) * 12 - Number(plan.price_yearly)
  return saving > 0 ? saving : 0
}

interface Props {
  plans: Plan[]
  currentPlanId?: string | null
  currentStatus?: string | null
  pendingRequest?: boolean
  /** Transfer instructions (from NEXT_PUBLIC_PAYMENT_INSTRUCTIONS). */
  instructions: string | null
  /** Optional link for "contact us" (e.g. a wa.me link). */
  contactUrl?: string | null
}

const PURCHASABLE = ['starter', 'growth', 'business']

export default function PlanRequestPanel({
  plans,
  currentPlanId,
  currentStatus,
  pendingRequest,
  instructions,
  contactUrl,
}: Props) {
  const [cycle, setCycle] = useState<BillingCycle>('monthly')
  const [selected, setSelected] = useState<Plan | null>(null)
  const visible = plans.filter((p) => p.is_public && PURCHASABLE.includes(p.id))

  return (
    <div className="space-y-5" dir="rtl">
      {pendingRequest && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-700">
          <Clock size={18} className="mt-0.5 shrink-0" />
          <p>
            لديك طلب اشتراك قيد المراجعة، وسيُفعَّل فور تأكيد التحويل. لتصحيح رقم المرجع، أرسل طلباً جديداً
            وسيحلّ محل الطلب السابق.
          </p>
        </div>
      )}

      {/* Billing cycle toggle */}
      <div className="flex justify-center">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1 text-sm">
          {(['monthly', 'yearly'] as BillingCycle[]).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCycle(c)}
              className={`rounded-lg px-5 py-2 font-semibold transition ${
                cycle === c ? 'bg-primary-solid text-white' : 'text-zinc-700 hover:text-ink'
              }`}
            >
              {c === 'monthly' ? 'شهري' : 'سنوي'}
            </button>
          ))}
        </div>
      </div>

      {/* Plan cards */}
      <div className="grid gap-4 md:grid-cols-3">
        {visible.map((plan) => {
          const price = priceFor(plan, cycle)
          const isCurrent =
            plan.id === currentPlanId && (currentStatus === 'active' || currentStatus === 'past_due')
          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-2xl border p-5 ${
                isCurrent ? 'border-primary/60 bg-primary-soft/60' : 'border-line bg-surface'
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-lg font-bold text-ink">{plan.name_ar}</h3>
                {isCurrent && (
                  <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary-ink">
                    باقتك الحالية
                  </span>
                )}
              </div>
              <p className="mb-1 text-2xl font-extrabold text-primary-ink">{formatPrice(price, plan.currency)}</p>
              <p className="mb-4 text-xs text-muted">
                {hasPrice(price) ? (cycle === 'yearly' ? 'في السنة' : 'في الشهر') : 'سعر مخصص حسب احتياجك'}
                {cycle === 'yearly' && yearlySaving(plan) > 0 && (
                  <span className="mr-2 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700">
                    وفّر {formatMoney(yearlySaving(plan), plan.currency)}
                  </span>
                )}
              </p>
              <ul className="mb-5 space-y-2 text-sm text-zinc-700">
                <li className="flex items-center gap-2">
                  <Users size={15} className="text-primary-ink" />
                  حتى {plan.seat_limit.toLocaleString(APP_LOCALE)} موظف
                </li>
                <li className="flex items-center gap-2">
                  <Check size={15} className="text-emerald-700" />
                  عملاء محتملين بدون حد
                </li>
                {plan.ai_monthly_limit !== undefined && (
                <li className="flex items-center gap-2">
                  <Check size={15} className="text-emerald-700" />
                  {plan.ai_monthly_limit == null
                    ? 'مساعد ذكي بلا حد شهري'
                    : `مساعد ذكي: ${plan.ai_monthly_limit.toLocaleString(APP_LOCALE)} طلب شهرياً`}
                </li>
                )}
              </ul>
              <div className="mt-auto space-y-2">
                <button
                  type="button"
                  onClick={() => setSelected(plan)}
                  className="w-full rounded-xl bg-primary-solid py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover"
                >
                  {isCurrent ? 'تجديد الباقة' : hasPrice(price) ? 'اشترك في الباقة' : 'اطلب الباقة'}
                </button>
                {!hasPrice(price) && contactUrl && (
                  <a
                    href={contactUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full rounded-xl border border-line py-2 text-center text-sm text-zinc-700 transition hover:border-primary/50 hover:text-ink"
                  >
                    تواصل معنا
                  </a>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {selected && (
        <RequestModal
          plan={selected}
          cycle={cycle}
          instructions={instructions}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────

function RequestModal({
  plan,
  cycle: initialCycle,
  instructions,
  onClose,
}: {
  plan: Plan
  cycle: BillingCycle
  instructions: string | null
  onClose: () => void
}) {
  const router = useRouter()
  const [cycle, setCycle] = useState<BillingCycle>(initialCycle)
  const [method, setMethod] = useState<PlanRequestInput['method']>('instapay')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const [isPending, startTransition] = useTransition()
  const price = priceFor(plan, cycle)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setFieldErrors({})
    startTransition(async () => {
      const res = await requestPlanChange({
        planId: plan.id as PlanRequestInput['planId'],
        billingCycle: cycle,
        method,
        reference,
        notes: notes || undefined,
      })
      if (res.success) {
        setDone(true)
        router.refresh()
      } else {
        setError(res.error)
        setFieldErrors((res.fieldErrors as Record<string, string>) || {})
      }
    })
  }

  const inputCls =
    'w-full rounded-xl border border-line bg-zinc-100 px-3 py-2.5 text-sm text-ink ' +
    'outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <>
      <div className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 p-4" dir="rtl">
        <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <h3 className="text-lg font-bold text-ink">طلب اشتراك: {plan.name_ar}</h3>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-zinc-50 hover:text-ink">
              <X size={20} />
            </button>
          </div>

          {done ? (
            <div className="space-y-4 p-6 text-center">
              <CheckCircle2 size={44} className="mx-auto text-emerald-700" />
              <p className="text-base font-semibold text-ink">تم إرسال طلبك</p>
              <p className="text-sm text-muted">
                سنراجع التحويل ونفعّل الباقة في أقرب وقت، وسيُفعَّل حسابك تلقائياً دون أي إجراء منك.
              </p>
              <button type="button" onClick={onClose} className="rounded-xl bg-primary-solid px-6 py-2 text-sm font-bold text-white">
                حسناً
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5 overflow-y-auto p-6">
              {error && (
                <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-700">{error}</div>
              )}

              {/* Summary */}
              <div className="rounded-xl border border-line bg-surface p-4 text-sm">
                <div className="mb-3 flex gap-2">
                  {(['monthly', 'yearly'] as BillingCycle[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCycle(c)}
                      className={`flex-1 rounded-lg border py-1.5 font-semibold ${
                        cycle === c
                          ? 'border-primary bg-primary-soft text-primary-ink'
                          : 'border-line text-muted'
                      }`}
                    >
                      {c === 'monthly' ? 'شهري' : 'سنوي'}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-zinc-700">
                  <span>المبلغ المطلوب</span>
                  <span className="font-bold text-ink">{formatPrice(price, plan.currency)}</span>
                </div>
                {!hasPrice(price) && (
                  <p className="mt-2 text-xs text-muted">
                    يُحدَّد سعر هذه الباقة بالاتفاق. أرسل الطلب وسنتواصل معك بالتفاصيل قبل أي تحويل.
                  </p>
                )}
              </div>

              {/* Transfer instructions BEFORE the reference field */}
              <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-4">
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-700">
                  <Info size={16} /> تعليمات الدفع
                </p>
                <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700">
                  {instructions ?? 'سنرسل لك بيانات التحويل على البريد الإلكتروني أو الجوال المسجّلين بعد إرسال الطلب.'}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-700">طريقة الدفع</label>
                <select value={method} onChange={(e) => setMethod(e.target.value as PlanRequestInput['method'])} className={inputCls}>
                  <option value="instapay">إنستاباي</option>
                  <option value="bank_transfer">تحويل بنكي</option>
                </select>
                {fieldErrors.method && <p className="mt-1 text-xs text-red-700">{fieldErrors.method}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-700">رقم مرجع التحويل</label>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={method === 'instapay' ? 'مثال: رقم العملية في إنستاباي' : 'مثال: رقم الحوالة البنكية'}
                  className={inputCls}
                  dir="ltr"
                  maxLength={200}
                  required
                />
                {fieldErrors.reference && <p className="mt-1 text-xs text-red-700">{fieldErrors.reference}</p>}
                {!hasPrice(price) && (
                  <p className="mt-1 text-xs text-zinc-500">إن لم تُحوِّل بعد، اكتب &quot;لم يتم التحويل بعد&quot;.</p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-zinc-700">ملاحظات (اختياري)</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  maxLength={500}
                  className={inputCls}
                  placeholder="مثلاً: اسم صاحب الحساب المحوِّل"
                />
                {fieldErrors.notes && <p className="mt-1 text-xs text-red-700">{fieldErrors.notes}</p>}
              </div>

              <button
                type="submit"
                disabled={isPending}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-solid py-3 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
              >
                {isPending && <Loader2 size={16} className="animate-spin" />}
                إرسال الطلب
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  )
}
