import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, FileText, User } from 'lucide-react'
import { notFound } from 'next/navigation'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

export const metadata = {
  title: 'تفاصيل الاستيراد',
}

export default async function ImportDetailsPage({ params }: { params: { batchId: string } }) {
  const supabase = createClient()
  const { batchId } = params

  // 1. Fetch metadata from audit_logs
  const { data } = await supabase
    .from('audit_logs')
    .select('created_at, details, profiles!user_id(full_name)')
    .eq('action', 'IMPORT')
    .eq('entity', 'LEAD')
    .filter('details->>batch_id', 'eq', batchId)
    .single()

  const auditLog = data as any

  if (!auditLog) {
    notFound()
  }

  // 2. Fetch system_fields for dynamic columns
  const { data: systemFieldsData } = await supabase
    .from('system_fields')
    .select('*')
    .eq('module', 'LEADS')
    .eq('is_active', true)
    .order('display_order', { ascending: true })

  const systemFields = (systemFieldsData || []) as any[]

  // 3. Fetch leads imported in this batch
  const { data: dataLeads } = await supabase
    .from('leads')
    .select('id, lead_name, unified_phone, lead_status, lead_source, created_at, custom_data')
    .eq('import_batch_id', batchId)
    .order('created_at', { ascending: true })

  const leads = dataLeads as any[]

  const details = auditLog.details as any
  const upserted = details?.upserted || 0
  const duplicates = details?.duplicates || 0
  const actualCount = leads?.length || 0

  return (
    <div className="mx-auto max-w-7xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <div className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link prefetch={false}
            href="/settings/import-history"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-muted transition hover:bg-zinc-100 hover:text-ink"
          >
            <ArrowRight size={20} />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-ink">تفاصيل عملية الاستيراد</h1>
            <p className="mt-1 text-sm text-muted font-mono text-xs">{batchId}</p>
          </div>
        </div>
      </div>

      {/* ── Summary Cards ─────────────────────────────────────────────────── */}
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-5">
          <div className="mb-2 text-xs font-bold uppercase tracking-widest text-zinc-500">التاريخ والوقت</div>
          <div className="text-sm font-medium text-ink">
            {new Date(auditLog.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, dateStyle: 'full', timeStyle: 'short' })}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5">
          <div className="mb-2 text-xs font-bold uppercase tracking-widest text-zinc-500">المسؤول عن الرفع</div>
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <User size={16} className="text-primary-ink" />
            {(auditLog.profiles as any)?.full_name || 'غير معروف'}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-emerald-500/10 p-5 ring-1 ring-inset ring-emerald-500/20">
          <div className="mb-2 text-xs font-bold uppercase tracking-widest text-emerald-600">تم استيرادهم</div>
          <div className="text-2xl font-bold text-emerald-700">+{upserted}</div>
        </div>

        <div className="rounded-xl border border-line bg-amber-500/10 p-5 ring-1 ring-inset ring-amber-500/20">
          <div className="mb-2 text-xs font-bold uppercase tracking-widest text-amber-600">مكررين (تم تخطيهم)</div>
          <div className="text-2xl font-bold text-amber-700">{duplicates}</div>
        </div>
      </div>

      {/* ── Imported Leads Table ──────────────────────────────────────────── */}
      <div className="rounded-xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
            <FileText size={18} className="text-primary-ink" />
            العملاء المضافين
            <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-primary-ink">
              {actualCount}
            </span>
          </h2>
        </div>

        {actualCount === 0 ? (
          <div className="p-8 text-center text-muted">
            لا يوجد عملاء مرتبطين بهذه العملية. (ربما تم التراجع عنها مسبقاً أو جميعهم مكررين).
          </div>
        ) : (
          <div className="overflow-auto max-h-[calc(100vh-300px)]">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="bg-canvas/50">
                  <th className="px-5 py-3 text-start font-bold text-muted">الاسم</th>
                  <th className="px-5 py-3 text-start font-bold text-muted">الهاتف</th>
                  <th className="px-5 py-3 text-start font-bold text-muted">الحالة</th>
                  <th className="px-5 py-3 text-start font-bold text-muted">المصدر</th>
                  {systemFields.map((field) => (
                    <th key={field.id} className="px-5 py-3 text-start font-bold text-muted">
                      {field.field_label}
                    </th>
                  ))}
                  <th className="px-5 py-3 text-start font-bold text-muted">تاريخ الإضافة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {leads?.map((lead) => (
                  <tr key={lead.id} className="hover:bg-zinc-50 transition">
                    <td className="px-5 py-3 font-medium text-ink">{lead.lead_name}</td>
                    <td className="px-5 py-3 font-mono text-teal-700">{lead.unified_phone}</td>
                    <td className="px-5 py-3 text-zinc-700">
                      {lead.lead_status ? (
                        <span className="rounded bg-zinc-200 px-2 py-1 text-xs">{lead.lead_status}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-5 py-3 text-zinc-700">
                      {lead.lead_source ? (
                        <span className="rounded bg-zinc-200 px-2 py-1 text-xs">{lead.lead_source}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    {systemFields.map((field) => (
                      <td key={field.id} className="px-5 py-3 text-zinc-700">
                        {lead.custom_data?.[field.field_name] ? String(lead.custom_data[field.field_name]) : '—'}
                      </td>
                    ))}
                    <td className="px-5 py-3 text-muted text-xs">
                      {new Date(lead.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Duplicated Leads Table ──────────────────────────────────────────── */}
      {(details?.duplicated_leads && details.duplicated_leads.length > 0) && (
        <div className="mt-8 rounded-xl border border-amber-500/20 bg-surface">
          <div className="flex items-center justify-between border-b border-amber-500/20 p-5">
            <h2 className="flex items-center gap-2 text-lg font-bold text-amber-600">
              العملاء المكررين (لم يتم استيرادهم)
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700">
                {details.duplicated_leads.length}
              </span>
            </h2>
          </div>
          
          <div className="p-4 bg-amber-500/5 text-sm text-amber-700 border-b border-amber-500/10">
            تم تجاهل هؤلاء العملاء لأن رقم الهاتف الموحد (Unified Phone) مسجل مسبقاً في قاعدة البيانات.
          </div>

          <div className="overflow-auto max-h-[calc(100vh-400px)]">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="bg-canvas/50">
                  <th className="px-5 py-3 text-start font-bold text-muted">الاسم</th>
                  <th className="px-5 py-3 text-start font-bold text-muted">الهاتف الموحد</th>
                  <th className="px-5 py-3 text-start font-bold text-muted">سبب الاستبعاد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {details.duplicated_leads.map((dup: { name: string; phone: string }, idx: number) => (
                  <tr key={idx} className="hover:bg-zinc-50 transition">
                    <td className="px-5 py-3 font-medium text-ink">{dup.name || 'بدون اسم'}</td>
                    <td className="px-5 py-3 font-mono text-amber-700">{dup.phone}</td>
                    <td className="px-5 py-3 text-muted text-xs">مكرر - موجود مسبقاً</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
