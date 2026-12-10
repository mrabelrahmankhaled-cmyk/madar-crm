import { requirePlatformAdmin } from '@/lib/platform/server'
import { ACTION_LABELS, PLAN_NAMES } from '@/lib/platform/format'
import { formatMoney } from '@/lib/billing/subscription'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

export const metadata = { title: 'سجل النشاط — لوحة المنصة' }

interface AuditRow {
  id: string
  created_at: string
  action: string
  details: Record<string, any>
  tenant_name: string | null
  actor_email: string | null
}

const STATUS_AR: Record<string, string> = {
  trial: 'تجربة', active: 'نشط', past_due: 'متأخر السداد', suspended: 'موقوف', cancelled: 'ملغي',
}

function describe(row: AuditRow): string {
  const d = row.details ?? {}
  switch (row.action) {
    case 'activate_plan':
      return `${PLAN_NAMES[d.plan] ?? d.plan} · ${d.cycle === 'yearly' ? 'سنوي' : 'شهري'}${d.amount != null ? ` · ${formatMoney(d.amount, d.currency ?? 'USD')}` : ''}${d.payment_id ? ' · من طلب دفع' : ''}`
    case 'reject_payment':
      return `السبب: ${d.reason ?? '—'}`
    case 'extend_trial':
      return `+${d.days} يوماً ← ${d.to ? new Date(d.to).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' }) : '—'}`
    case 'set_status':
      return `${STATUS_AR[d.from] ?? d.from} ← ${STATUS_AR[d.to] ?? d.to}${d.reason ? ` · ${d.reason}` : ''}`
    case 'set_seat_override':
      return d.override == null ? 'العودة إلى حد الباقة' : `حد استثنائي: ${d.override} موظف (كان ${d.from})`
    default:
      return JSON.stringify(d)
  }
}

export default async function SuperAdminAudit() {
  const { supabase } = await requirePlatformAdmin()
  const { data, error } = await supabase.rpc('admin_list_audit_log', { p_limit: 200 })
  const rows = (data as AuditRow[]) ?? []

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">سجل النشاط</h1>
        <p className="text-sm text-muted">آخر 200 عملية على حسابات الشركات (للقراءة فقط).</p>
      </div>
      {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700">تعذّر تحميل السجل.</p>}
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">لا توجد عمليات بعد.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface text-muted">
              <tr>
                <th className="px-4 py-3 text-start font-medium">الوقت</th>
                <th className="px-4 py-3 text-start font-medium">الشركة</th>
                <th className="px-4 py-3 text-start font-medium">العملية</th>
                <th className="px-4 py-3 text-start font-medium">التفاصيل</th>
                <th className="px-4 py-3 text-start font-medium">بواسطة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-ink">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted" dir="ltr">
                    {new Date(r.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-3">{r.tenant_name ?? '—'}</td>
                  <td className="px-4 py-3 font-semibold">{ACTION_LABELS[r.action] ?? r.action}</td>
                  <td className="px-4 py-3 text-zinc-700">{describe(r)}</td>
                  <td className="px-4 py-3 text-xs text-muted" dir="ltr">{r.actor_email ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
