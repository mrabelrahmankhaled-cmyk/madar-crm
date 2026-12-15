import Link from 'next/link'
import { requirePlatformAdmin } from '@/lib/platform/server'
import PendingQueue from '@/components/platform/PendingQueue'
import { formatMoney } from '@/lib/billing/subscription'
import type { PaymentRow } from '@/lib/platform/format'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

export const metadata = { title: 'نظرة عامة — لوحة المنصة' }

interface Kpis {
  tenants_total: number
  tenants_paying: number
  trials_active: number
  trials_ending_3d: number
  past_due: number
  suspended: number
  pending_payments: number
  /** Monthly recurring revenue per currency, e.g. { USD: 158, EGP: 1500 } */
  mrr: Record<string, number | string> | null
  paying_without_price: number
}

export default async function SuperAdminOverview() {
  const { supabase } = await requirePlatformAdmin()

  const [{ data: kpiRows, error: kpiError }, { data: pending, error: payError }] = await Promise.all([
    supabase.rpc('admin_platform_kpis'),
    supabase.rpc('admin_list_payments', { p_status: 'pending' }),
  ])
  const k: Kpis | null = Array.isArray(kpiRows) ? kpiRows[0] : kpiRows
  const queue = (pending as PaymentRow[]) ?? []

  const card = (label: string, value: string | number, href?: string, tone = 'default') => {
    const toneCls =
      tone === 'warn'
        ? 'border-amber-500/30 bg-amber-500/5'
        : tone === 'danger'
          ? 'border-red-500/30 bg-red-500/5'
          : 'border-line bg-surface'
    const inner = (
      <div className={`h-full rounded-2xl border p-4 transition ${toneCls} ${href ? 'hover:border-primary/50' : ''}`}>
        <p className="text-xs text-muted">{label}</p>
        <p className="mt-1 text-2xl font-extrabold text-ink">{value}</p>
      </div>
    )
    return href ? <Link prefetch={false} href={href}>{inner}</Link> : inner
  }

  return (
    <div className="space-y-8">
      {(kpiError || payError) && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700">
          تعذّر تحميل بعض البيانات. حدّث الصفحة.
        </p>
      )}

      {/* Priority: pending payments */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary-border bg-primary-soft/60 p-5">
        <div>
          <p className="text-sm text-primary-ink">طلبات دفع في انتظار المراجعة</p>
          <p className="text-4xl font-black text-ink">{(k?.pending_payments ?? queue.length).toLocaleString(APP_LOCALE)}</p>
        </div>
        <p className="max-w-md text-sm text-zinc-700">
          راجع التحويل، ثم فعّل الاشتراك أو ارفضه مع ذكر السبب. سيظهر السبب لمدير الشركة في صفحة الاشتراك.
        </p>
      </section>

      {/* KPIs */}
      {k && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {card('إجمالي الشركات', Number(k.tenants_total).toLocaleString(APP_LOCALE), '/super-admin/tenants')}
          {card('شركات مدفوعة نشطة', Number(k.tenants_paying).toLocaleString(APP_LOCALE), '/super-admin/tenants?status=active')}
          {card('تجارب نشطة', Number(k.trials_active).toLocaleString(APP_LOCALE), '/super-admin/tenants?status=trial')}
          {card('تنتهي خلال 3 أيام', Number(k.trials_ending_3d).toLocaleString(APP_LOCALE), '/super-admin/tenants?ending=3', Number(k.trials_ending_3d) > 0 ? 'warn' : 'default')}
          {card('متأخر السداد', Number(k.past_due).toLocaleString(APP_LOCALE), '/super-admin/tenants?status=past_due', Number(k.past_due) > 0 ? 'warn' : 'default')}
          {card('موقوفة', Number(k.suspended).toLocaleString(APP_LOCALE), '/super-admin/tenants?status=suspended', Number(k.suspended) > 0 ? 'danger' : 'default')}
          <MrrCard mrr={k.mrr} unpriced={Number(k.paying_without_price) || 0} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">الطلبات المعلقة</h2>
        <PendingQueue payments={queue} />
      </section>
    </div>
  )
}

/** MRR card: one line per currency (USD first), never summed across currencies. */
function MrrCard({ mrr, unpriced }: { mrr: Record<string, number | string> | null; unpriced: number }) {
  const entries = Object.entries(mrr ?? {})
    .filter(([, v]) => Number(v) > 0)
    .sort(([a], [b]) => (a === 'USD' ? -1 : b === 'USD' ? 1 : a.localeCompare(b)))
  return (
    <div className="col-span-2 h-full rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4" data-testid="mrr-card">
      <p className="text-xs text-muted">الدخل الشهري المتكرر (MRR) — لكل عملة على حدة</p>
      {entries.length === 0 ? (
        <p className="mt-1 text-2xl font-extrabold text-ink">—</p>
      ) : (
        <div className="mt-1 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          {entries.map(([code, value]) => (
            <p key={code} className="text-2xl font-extrabold text-ink" data-currency={code}>
              {formatMoney(value, code)}
            </p>
          ))}
        </div>
      )}
      {unpriced > 0 && (
        <p className="mt-1 text-[11px] text-amber-700">{unpriced} شركة مدفوعة دون مبلغ أو سعر مسجّل (غير محتسبة)</p>
      )}
    </div>
  )
}
