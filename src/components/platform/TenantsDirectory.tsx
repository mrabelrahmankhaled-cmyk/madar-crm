'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, MessageCircle, Search, Settings2, ShieldAlert } from 'lucide-react'
import { extendTrial, setSeatOverride, setTenantStatus, setWhatsAppAddon } from '@/app/actions/platform'
import { formatDate } from '@/lib/billing/subscription'
import { PLAN_NAMES, endsWithinDays, tenantEndDate, waLink, type TenantRow } from '@/lib/platform/format'
import ActivatePlanForm from './ActivatePlanForm'
import { ErrorNote, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, inputCls } from './ui'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

const STATUS_FILTERS = [
  { id: 'all', label: 'الكل' },
  { id: 'trial', label: 'تجربة' },
  { id: 'active', label: 'نشط' },
  { id: 'past_due', label: 'متأخر السداد' },
  { id: 'suspended', label: 'موقوف' },
  { id: 'cancelled', label: 'ملغي' },
]

export default function TenantsDirectory({
  tenants,
  initialStatus,
  initialEnding,
  initialQuery,
}: {
  tenants: TenantRow[]
  initialStatus: string
  initialEnding: boolean
  initialQuery: string
}) {
  const [query, setQuery] = useState(initialQuery)
  const [status, setStatus] = useState(STATUS_FILTERS.some((s) => s.id === initialStatus) ? initialStatus : 'all')
  const [endingSoon, setEndingSoon] = useState(initialEnding)
  const [managing, setManaging] = useState<TenantRow | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')
    return tenants.filter((t) => {
      if (status !== 'all' && t.status !== status) return false
      if (endingSoon && !endsWithinDays(t, 3)) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        (t.contact_email ?? '').toLowerCase().includes(q) ||
        (t.contact_name ?? '').toLowerCase().includes(q) ||
        (qDigits.length >= 3 && (t.contact_phone ?? '').replace(/\D/g, '').includes(qDigits))
      )
    })
  }, [tenants, query, status, endingSoon])

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم الشركة أو الإيميل أو الموبايل"
            className={`${inputCls} pr-9`}
            aria-label="بحث"
          />
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1 text-xs">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatus(f.id)}
              className={`rounded-lg px-3 py-1.5 font-semibold ${status === f.id ? 'bg-primary-solid text-white' : 'text-zinc-700 hover:text-ink'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setEndingSoon((v) => !v)}
          aria-pressed={endingSoon}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
            endingSoon ? 'border-amber-500/60 bg-amber-500/15 text-amber-700' : 'border-line text-zinc-700 hover:text-ink'
          }`}
        >
          تنتهي خلال 3 أيام
        </button>
      </div>

      <p className="text-xs text-zinc-500">
        {filtered.length.toLocaleString(APP_LOCALE)} من {tenants.length.toLocaleString(APP_LOCALE)} شركة
      </p>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface text-muted">
            <tr>
              <th className="px-4 py-3 text-start font-medium">الشركة</th>
              <th className="px-4 py-3 text-start font-medium">التواصل</th>
              <th className="px-4 py-3 text-start font-medium">الباقة والحالة</th>
              <th className="px-4 py-3 text-start font-medium">الموظفون</th>
              <th className="px-4 py-3 text-start font-medium">الانتهاء</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-ink">
            {filtered.map((t) => {
              const wa = waLink(t.contact_phone, `مرحباً ${t.contact_name ?? ''}، بخصوص حساب ${t.name}`)
              const end = tenantEndDate(t)
              const soon = endsWithinDays(t, 3)
              const atLimit = t.seats_used >= t.seat_limit
              return (
                <tr key={t.id} data-testid="tenant-row">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{t.name}</p>
                    <p className="text-xs text-zinc-500">
                      {Number(t.leads_count).toLocaleString(APP_LOCALE)} عميل محتمل
                      {t.pending_payments > 0 && <span className="mr-2 text-primary-ink">· طلب دفع معلق</span>}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="text-ink">{t.contact_name ?? '—'}</p>
                    <p className="text-muted" dir="ltr">{t.contact_email ?? ''}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-muted" dir="ltr">{t.contact_phone ?? ''}</span>
                      {wa && (
                        <a href={wa} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:text-emerald-700" aria-label="واتساب">
                          <MessageCircle size={15} />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className="mb-1">
                      {PLAN_NAMES[t.plan] ?? t.plan}
                      {t.billing_cycle && t.status !== 'trial' ? ` · ${t.billing_cycle === 'yearly' ? 'سنوي' : 'شهري'}` : ''}
                    </p>
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-3">
                    <span className={atLimit ? 'font-semibold text-red-700' : ''}>
                      {t.seats_used} / {t.seat_limit}
                    </span>
                    {t.seat_limit_override != null && (
                      <span className="mr-2 rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-700" title="حد استثنائي مختلف عن حد الباقة">
                        استثنائي
                      </span>
                    )}
                    {t.whatsapp_addon_enabled && (
                      <span data-testid="wa-badge" className="mr-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700" title="باقة واتساب مفعّلة">
                        واتساب {t.whatsapp_numbers_used}/{t.max_whatsapp_numbers}
                      </span>
                    )}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs ${soon ? 'font-semibold text-amber-700' : 'text-zinc-700'}`}>
                    {formatDate(end)}
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setManaging(t)} className={`${btnGhost} px-3 py-1.5 text-xs`}>
                      <Settings2 size={14} /> إدارة
                    </button>
                  </td>
                </tr>
              )
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">لا توجد شركات مطابقة.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {managing && <ManageTenantDialog tenant={managing} onClose={() => setManaging(null)} />}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────

type Section = 'plan' | 'trial' | 'seats' | 'whatsapp' | 'status'

function ManageTenantDialog({ tenant, onClose }: { tenant: TenantRow; onClose: () => void }) {
  const router = useRouter()
  const [section, setSection] = useState<Section>('plan')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [customDays, setCustomDays] = useState('')
  const [seats, setSeats] = useState(tenant.seat_limit_override != null ? String(tenant.seat_limit_override) : '')
  const [waEnabled, setWaEnabled] = useState(tenant.whatsapp_addon_enabled)
  const [waMax, setWaMax] = useState(String(tenant.max_whatsapp_numbers ?? 1))
  const [confirmSuspend, setConfirmSuspend] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) => {
    setError(null)
    setMessage(null)
    startTransition(async () => {
      const res = await fn()
      if (res.success) {
        setMessage(ok)
        router.refresh()
      } else setError(res.error ?? 'تعذّر التنفيذ.')
    })
  }

  const tabs: { id: Section; label: string }[] = [
    { id: 'plan', label: 'الباقة والدفع' },
    { id: 'trial', label: 'التجربة' },
    { id: 'seats', label: 'حد الموظفين' },
    { id: 'whatsapp', label: 'واتساب' },
    { id: 'status', label: 'حالة الحساب' },
  ]

  return (
    <Modal title={`إدارة: ${tenant.name}`} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted">
        <StatusBadge status={tenant.status} />
        <span>{PLAN_NAMES[tenant.plan] ?? tenant.plan}</span>
        <span>·</span>
        <span>{tenant.seats_used} / {tenant.seat_limit} موظف</span>
        <span>·</span>
        <span>الانتهاء: {formatDate(tenantEndDate(tenant))}</span>
      </div>

      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1 text-xs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setSection(t.id); setError(null); setMessage(null) }}
            className={`rounded-lg px-3 py-1.5 font-semibold ${section === t.id ? 'bg-primary-solid text-white' : 'text-zinc-700 hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <ErrorNote message={error} />
        {message && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700">{message}</p>}

        {section === 'plan' && (
          <>
            <p className="text-sm text-muted">
              تفعيل الباقة أو تغييرها مع تسجيل الدفعة. يُفتح الحساب فوراً إن كان مغلقاً.
              {tenant.pending_payments > 0 && ' لدى الشركة طلب معلّق، ويُفضَّل تأكيده من صفحة الطلبات.'}
            </p>
            <ActivatePlanForm
              tenantId={tenant.id}
              defaults={{ planId: tenant.plan, cycle: (tenant.billing_cycle as 'monthly' | 'yearly') ?? 'monthly' }}
              onDone={() => { setMessage('تم تفعيل الباقة.'); router.refresh() }}
            />
          </>
        )}

        {section === 'trial' && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              يُحتسب التمديد من تاريخ انتهاء التجربة الحالي، أو من اليوم إن كانت قد انتهت، ويعود الحساب إلى حالة &quot;تجربة&quot;.
            </p>
            <div className="flex flex-wrap gap-2">
              {[7, 14].map((d) => (
                <button key={d} type="button" disabled={isPending} className={btnPrimary}
                  onClick={() => run(() => extendTrial(tenant.id, d), `تم تمديد التجربة ${d} يوماً.`)}>
                  +{d} يوماً
                </button>
              ))}
              <div className="flex items-center gap-2">
                <input value={customDays} onChange={(e) => setCustomDays(e.target.value)} inputMode="numeric" dir="ltr"
                  className={`${inputCls} w-24`} placeholder="أيام" aria-label="عدد أيام مخصص" />
                <button type="button" disabled={isPending} className={btnGhost}
                  onClick={() => {
                    const n = Number(customDays)
                    if (!Number.isInteger(n) || n < 1 || n > 90) { setError('أدخل عدد أيام بين 1 و90.'); return }
                    run(() => extendTrial(tenant.id, n), `تم تمديد التجربة ${n} يوماً.`)
                  }}>
                  تمديد مخصص
                </button>
              </div>
            </div>
          </div>
        )}

        {section === 'whatsapp' && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              باقة واتساب الرسمية (Cloud API): ربط الأرقام وصندوق المحادثات والإرسال. عدد الأرقام المربوطة حاليًا: {tenant.whatsapp_numbers_used}.
              إيقاف الباقة لا يحذف الأرقام أو المحادثات، لكنه يوقف الإرسال والاستقبال.
            </p>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" role="switch" name="wa_enabled" checked={waEnabled} onChange={(e) => setWaEnabled(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
              تفعيل باقة واتساب
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input name="wa_max" value={waMax} onChange={(e) => setWaMax(e.target.value)} inputMode="numeric" dir="ltr"
                className={`${inputCls} w-32`} placeholder="عدد الأرقام" aria-label="الحد الأقصى لأرقام واتساب" />
              <button type="button" disabled={isPending} className={btnPrimary}
                onClick={() => {
                  const n = Number(waMax)
                  if (!Number.isInteger(n) || n < 0 || n > 100) { setError('أدخل عدد أرقام بين 0 و100.'); return }
                  run(() => setWhatsAppAddon(tenant.id, waEnabled, n), waEnabled ? `تم تفعيل باقة واتساب بحد ${n} ${n === 1 ? 'رقم' : 'أرقام'}.` : 'تم إيقاف باقة واتساب.')
                }}>
                حفظ إعدادات واتساب
              </button>
            </div>
            {waEnabled && Number(waMax) < tenant.whatsapp_numbers_used && (
              <p className="text-xs text-amber-800">الحد أقل من الأرقام المربوطة حاليًا: الأرقام الحالية تبقى، ولا يمكن إضافة أرقام جديدة.</p>
            )}
          </div>
        )}

        {section === 'seats' && (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              يُحدَّد حد الموظفين من الباقة، ويتجاوزه الحد الاستثنائي إلى أن تعيده إلى الافتراضي.
              {tenant.seat_limit_override != null && ` (الحد الاستثنائي الحالي: ${tenant.seat_limit_override})`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input value={seats} onChange={(e) => setSeats(e.target.value)} inputMode="numeric" dir="ltr"
                className={`${inputCls} w-32`} placeholder="عدد الموظفين" aria-label="حد استثنائي" />
              <button type="button" disabled={isPending} className={btnPrimary}
                onClick={() => {
                  const n = Number(seats)
                  if (!Number.isInteger(n) || n < 1 || n > 10000) { setError('أدخل رقماً بين 1 و10000.'); return }
                  run(() => setSeatOverride(tenant.id, n), `أصبح الحد الاستثنائي ${n} موظف.`)
                }}>
                حفظ الحد الاستثنائي
              </button>
              <button type="button" disabled={isPending || tenant.seat_limit_override == null} className={btnGhost}
                onClick={() => run(() => setSeatOverride(tenant.id, null), 'تمت العودة إلى حد الباقة الافتراضي.')}>
                إرجاع للافتراضي
              </button>
            </div>
            {tenant.seats_used > 0 && seats !== '' && Number(seats) < tenant.seats_used && (
              <p className="text-xs text-amber-700">
                الحد أقل من عدد الموظفين النشطين حالياً ({tenant.seats_used}). لن يُغلق أي حساب، لكن لن تتمكن الشركة من إضافة موظفين جدد.
              </p>
            )}
          </div>
        )}

        {section === 'status' && (
          <div className="space-y-3">
            {tenant.status === 'suspended' || tenant.status === 'cancelled' ? (
              <>
                <p className="text-sm text-muted">
                  تفتح إعادة التفعيل الحساب بحالة &quot;نشط&quot;. إن كانت الشركة ما زالت في التجربة، فاستخدم تمديد التجربة بدلاً من ذلك.
                </p>
                <button type="button" disabled={isPending} className={btnPrimary}
                  onClick={() => run(() => setTenantStatus(tenant.id, 'active', 'إعادة تفعيل من لوحة المنصة'), 'تمت إعادة تفعيل الحساب.')}>
                  إعادة تفعيل الحساب
                </button>
              </>
            ) : !confirmSuspend ? (
              <>
                <p className="text-sm text-muted">
                  يُغلق الإيقاف الحساب على جميع موظفي الشركة فوراً، مع بقاء البيانات محفوظة. يمكنك إعادة التفعيل في أي وقت.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnDanger} onClick={() => setConfirmSuspend(true)}>
                    <ShieldAlert size={15} /> إيقاف الحساب
                  </button>
                  {tenant.status === 'active' && (
                    <button type="button" disabled={isPending} className={btnGhost}
                      onClick={() => run(() => setTenantStatus(tenant.id, 'past_due', 'تحديد كمتأخر السداد'), 'أصبح الحساب متأخر السداد (ولا يزال يعمل).')}>
                      تحديد كمتأخر السداد
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3 rounded-xl border border-red-500/40 bg-red-500/10 p-4" role="alertdialog">
                <p className="text-sm font-semibold text-red-700">
                  هل تريد بالتأكيد إيقاف حساب «{tenant.name}»؟ سيُغلق الحساب على جميع الموظفين ({tenant.seats_used}) فوراً.
                </p>
                <input value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} className={inputCls}
                  placeholder="السبب (اختياري، يُسجَّل في سجل النشاط)" maxLength={500} />
                <div className="flex gap-2">
                  <button type="button" disabled={isPending} className={btnDanger}
                    onClick={() => run(async () => {
                      const r = await setTenantStatus(tenant.id, 'suspended', suspendReason || undefined)
                      if (r.success) setConfirmSuspend(false)
                      return r
                    }, 'تم إيقاف الحساب.')}>
                    {isPending && <Loader2 size={15} className="animate-spin" />}
                    نعم، أوقف الحساب
                  </button>
                  <button type="button" className={btnGhost} onClick={() => setConfirmSuspend(false)}>إلغاء</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
