'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Loader2, MessageCircle, Phone, Mail, XCircle, Inbox } from 'lucide-react'
import { rejectPayment } from '@/app/actions/platform'
import { METHOD_LABELS, formatDate, formatPrice } from '@/lib/billing/subscription'
import { PLAN_NAMES, waLink, type PaymentRow } from '@/lib/platform/format'
import ActivatePlanForm from './ActivatePlanForm'
import { ErrorNote, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, inputCls } from './ui'

export default function PendingQueue({ payments }: { payments: PaymentRow[] }) {
  const router = useRouter()
  const [activating, setActivating] = useState<PaymentRow | null>(null)
  const [rejecting, setRejecting] = useState<PaymentRow | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const finished = (msg: string) => {
    setActivating(null)
    setRejecting(null)
    setToast(msg)
    router.refresh()
    setTimeout(() => setToast(null), 4000)
  }

  if (payments.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">
        <Inbox size={28} className="mx-auto mb-2 opacity-60" />
        لا توجد طلبات معلّقة حالياً.
        {toast && <p className="mt-3 text-sm text-emerald-700">{toast}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {toast && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700">{toast}</p>
      )}

      {payments.map((p) => {
        const wa = waLink(p.contact_phone, `مرحباً ${p.contact_name ?? ''}، بخصوص طلب اشتراك ${p.tenant_name}`)
        return (
          <article
            key={p.id}
            data-testid="pending-payment"
            className="grid gap-4 rounded-2xl border border-line bg-surface p-4 lg:grid-cols-[1.2fr_1fr_1fr_auto]"
          >
            {/* Company */}
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-ink">{p.tenant_name}</h3>
                <StatusBadge status={p.tenant_status} />
              </div>
              <p className="text-xs text-muted">
                طلبه {p.requested_by_name ?? '—'} · {formatDate(p.created_at)}
              </p>
              {p.notes && <p className="text-xs text-muted">ملاحظة: {p.notes}</p>}
            </div>

            {/* Request */}
            <div className="space-y-1 text-sm">
              <p className="text-ink">
                <span className="font-semibold text-primary-ink">{PLAN_NAMES[p.plan_id] ?? p.plan_id}</span>
                {' · '}
                {p.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'}
              </p>
              <p className="text-zinc-700">{p.amount == null ? 'المبلغ: يُحدد بالاتفاق' : formatPrice(p.amount, p.currency)}</p>
              <p className="text-zinc-700">
                {METHOD_LABELS[p.method] ?? p.method}:{' '}
                <span className="font-mono text-xs text-ink" dir="ltr">{p.reference || '—'}</span>
              </p>
            </div>

            {/* Contact */}
            <div className="space-y-1 text-sm text-zinc-700">
              <p>{p.contact_name ?? '—'}</p>
              {p.contact_email && (
                <a href={`mailto:${p.contact_email}`} className="flex items-center gap-1.5 hover:text-ink" dir="ltr">
                  <Mail size={13} /> {p.contact_email}
                </a>
              )}
              {p.contact_phone && (
                <p className="flex items-center gap-1.5" dir="ltr">
                  <Phone size={13} /> {p.contact_phone}
                </p>
              )}
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-600/30"
                >
                  <MessageCircle size={13} /> واتساب
                </a>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-start gap-2 lg:flex-col">
              <button type="button" className={btnPrimary} onClick={() => setActivating(p)}>
                <CheckCircle2 size={15} /> تفعيل
              </button>
              <button type="button" className={btnGhost} onClick={() => setRejecting(p)}>
                <XCircle size={15} /> رفض
              </button>
            </div>
          </article>
        )
      })}

      {activating && (
        <Modal title={`تفعيل اشتراك: ${activating.tenant_name}`} onClose={() => setActivating(null)}>
          <p className="mb-3 text-sm text-muted">
            تأكّد من وصول التحويل فعلاً. يمكنك تعديل الباقة أو المدة أو المبلغ إذا اتفقت مع العميل على خلاف ذلك.
          </p>
          <ActivatePlanForm
            tenantId={activating.tenant_id}
            paymentId={activating.id}
            defaults={{
              planId: activating.plan_id,
              cycle: activating.billing_cycle,
              amount: activating.amount,
              currency: activating.currency,
              method: activating.method,
              reference: activating.reference,
            }}
            onDone={() => finished(`تم تفعيل اشتراك ${activating.tenant_name}.`)}
          />
        </Modal>
      )}

      {rejecting && (
        <RejectDialog
          payment={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => finished(`تم رفض طلب ${rejecting.tenant_name}.`)}
        />
      )}
    </div>
  )
}

const QUICK_REASONS = ['لم يصل التحويل', 'رقم المرجع غير صحيح', 'المبلغ المحوّل أقل من سعر الباقة']

function RejectDialog({ payment, onClose, onDone }: { payment: PaymentRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (reason.trim().length < 3) {
      setError('اكتب سبب الرفض (3 أحرف على الأقل).')
      return
    }
    startTransition(async () => {
      const res = await rejectPayment(payment.id, reason)
      if (res.success) onDone()
      else setError(res.error)
    })
  }

  return (
    <Modal title={`رفض طلب: ${payment.tenant_name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorNote message={error} />
        <p className="text-sm text-muted">سيظهر السبب لمدير الشركة في صفحة الاشتراك، فاكتبه بوضوح.</p>
        <div className="flex flex-wrap gap-2">
          {QUICK_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)} className="rounded-lg border border-line px-2.5 py-1 text-xs text-zinc-700 hover:border-primary/50">
              {r}
            </button>
          ))}
        </div>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={500}
          className={inputCls}
          placeholder="سبب الرفض"
          aria-label="سبب الرفض"
        />
        <button type="submit" disabled={isPending} className={`${btnDanger} w-full`}>
          {isPending && <Loader2 size={15} className="animate-spin" />}
          تأكيد الرفض
        </button>
      </form>
    </Modal>
  )
}
