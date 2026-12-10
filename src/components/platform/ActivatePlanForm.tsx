'use client'

import { useState, useTransition } from 'react'
import { Loader2 } from 'lucide-react'
import { activatePlan } from '@/app/actions/platform'
import { PLAN_NAMES } from '@/lib/platform/format'
import { CURRENCY_LABELS } from '@/lib/billing/subscription'
import { ErrorNote, btnPrimary, inputCls } from './ui'

type Cycle = 'monthly' | 'yearly'
type Method = 'bank_transfer' | 'instapay' | 'cash' | 'other'

/**
 * Activate / change plan and record the payment. Used for confirming a pending
 * request (paymentId set) and from the tenant manage dialog (manual payment).
 */
export default function ActivatePlanForm({
  tenantId,
  paymentId,
  defaults,
  onDone,
}: {
  tenantId: string
  paymentId?: string
  defaults?: { planId?: string; cycle?: Cycle; amount?: number | string | null; currency?: string | null; method?: string; reference?: string | null }
  onDone: () => void
}) {
  const initialPlan = ['starter', 'growth', 'business'].includes(defaults?.planId ?? '') ? defaults!.planId! : 'starter'
  const [planId, setPlanId] = useState(initialPlan)
  const [cycle, setCycle] = useState<Cycle>(defaults?.cycle ?? 'monthly')
  const [amount, setAmount] = useState(
    defaults?.amount !== null && defaults?.amount !== undefined && defaults.amount !== '' ? String(Number(defaults.amount)) : '',
  )
  const [method, setMethod] = useState<Method>(
    (['bank_transfer', 'instapay', 'cash', 'other'].includes(defaults?.method ?? '') ? defaults!.method : 'instapay') as Method,
  )
  const [currency, setCurrency] = useState((defaults?.currency || 'USD').toUpperCase())
  const [reference, setReference] = useState(defaults?.reference ?? '')
  const [periodEnd, setPeriodEnd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const amountNum = amount.trim() === '' ? null : Number(amount)
    if (amountNum !== null && (!Number.isFinite(amountNum) || amountNum < 0)) {
      setError('المبلغ غير صحيح.')
      return
    }
    startTransition(async () => {
      const res = await activatePlan({
        tenantId,
        planId: planId as 'starter' | 'growth' | 'business',
        billingCycle: cycle,
        amount: amountNum,
        method,
        reference: reference || undefined,
        periodEnd: periodEnd || undefined,
        paymentId,
        currency,
      })
      if (res.success) onDone()
      else setError(res.error)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <ErrorNote message={error} />
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm text-zinc-700">
          الباقة
          <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={`${inputCls} mt-1`}>
            {['starter', 'growth', 'business'].map((p) => (
              <option key={p} value={p}>{PLAN_NAMES[p]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-zinc-700">
          المدة
          <select value={cycle} onChange={(e) => setCycle(e.target.value as Cycle)} className={`${inputCls} mt-1`}>
            <option value="monthly">شهري</option>
            <option value="yearly">سنوي</option>
          </select>
        </label>
        <label className="text-sm text-zinc-700">
          المبلغ المدفوع فعلاً
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" dir="ltr" className={`${inputCls} mt-1`} placeholder="اختياري" />
        </label>
        <label className="text-sm text-zinc-700">
          عملة الدفع
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={`${inputCls} mt-1`} aria-label="عملة الدفع">
            {Object.entries(CURRENCY_LABELS).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-zinc-500">مثال: إنستاباي بالجنيه وإن كان السعر الرسمي بالدولار</span>
        </label>
        <label className="text-sm text-zinc-700">
          طريقة الدفع
          <select value={method} onChange={(e) => setMethod(e.target.value as Method)} className={`${inputCls} mt-1`}>
            <option value="instapay">إنستاباي</option>
            <option value="bank_transfer">تحويل بنكي</option>
            <option value="cash">نقداً</option>
            <option value="other">أخرى</option>
          </select>
        </label>
        <label className="text-sm text-zinc-700">
          رقم المرجع
          <input value={reference} onChange={(e) => setReference(e.target.value)} dir="ltr" className={`${inputCls} mt-1`} maxLength={200} />
        </label>
        <label className="text-sm text-zinc-700">
          نهاية الفترة
          <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} dir="ltr" className={`${inputCls} mt-1`} />
          <span className="mt-1 block text-[11px] text-zinc-500">اتركه فارغاً لاحتساب شهر أو سنة من اليوم</span>
        </label>
      </div>
      <button type="submit" disabled={isPending} className={`${btnPrimary} w-full`}>
        {isPending && <Loader2 size={15} className="animate-spin" />}
        {paymentId ? 'تأكيد الدفع وتفعيل الاشتراك' : 'تفعيل الباقة وتسجيل الدفعة'}
      </button>
    </form>
  )
}
