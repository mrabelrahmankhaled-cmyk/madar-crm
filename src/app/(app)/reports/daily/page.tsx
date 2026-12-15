import Link from 'next/link'
import { redirect } from 'next/navigation'
import { FileText, Sparkles } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'
import { ActivityTable, AnswerText, PipelineView, StaleLeadsTable, StatusChangesView } from '@/components/reports/ReportTables'
import GenerateReportButton from './GenerateReportButton'

export const metadata = { title: 'التقرير اليومي' }
export const dynamic = 'force-dynamic'

const day = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString(APP_LOCALE, { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export default async function DailyReportPage({ searchParams }: { searchParams: { id?: string } }) {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (me?.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-xl p-8 text-center" dir="rtl">
        <FileText size={32} className="mx-auto mb-3 text-zinc-500" />
        <h1 className="mb-2 text-xl font-bold text-ink">التقرير اليومي</h1>
        <p className="text-muted">التقرير اليومي متاح لمدير الشركة فقط. يمكنك استخدام «اسأل مدار» لتقارير فريقك.</p>
      </div>
    )
  }

  const { data: list } = await supabase.from('manager_reports')
    .select('id, report_date, source, created_at')
    .order('report_date', { ascending: false }).order('created_at', { ascending: false }).limit(30)
  const reports: any[] = list ?? []
  const selectedId = searchParams.id && reports.some((r) => r.id === searchParams.id) ? searchParams.id : reports[0]?.id
  const { data: report } = selectedId
    ? await supabase.from('manager_reports').select('*').eq('id', selectedId).maybeSingle()
    : { data: null }
  const s = report?.snapshot ?? {}

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6" dir="rtl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">التقرير اليومي</h1>
          <p className="mt-1 text-sm text-muted">ملخص أداء الفريق يصل تلقائياً مساء كل يوم، ويمكنك إنشاؤه الآن في أي وقت.</p>
        </div>
        <GenerateReportButton />
      </header>

      {!report ? (
        <p className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-muted">
          لا توجد تقارير بعد. اضغط «إنشاء تقرير اليوم الآن» لإنشاء أول تقرير.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_14rem]">
          <div className="space-y-6">
            <section className="rounded-2xl border border-primary-border bg-surface p-5 shadow-card" data-testid="daily-narrative">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-ink"><Sparkles size={18} className="text-primary-ink" /> {day(report.report_date)}</h2>
                <span className="text-xs text-zinc-500">
                  {report.source === 'manual' ? 'أُنشئ يدوياً' : 'تقرير تلقائي'} ·{' '}
                  {new Date(report.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
              {report.narrative
                ? <AnswerText text={report.narrative} />
                : <p className="text-sm text-muted">لم يتوفر الملخص المكتوب لهذا التقرير (رصيد الذكاء الاصطناعي أو الخدمة غير متاحة)، والأرقام أدناه كاملة.</p>}
            </section>
            <section className="space-y-2"><h3 className="font-bold text-ink">نشاط الموظفين</h3><ActivityTable data={s.activity} /></section>
            <section className="space-y-2"><h3 className="font-bold text-ink">تغييرات حالات العملاء</h3><StatusChangesView data={s.status_changes} /></section>
            <section className="space-y-2"><h3 className="font-bold text-ink">عملاء دون متابعة</h3><StaleLeadsTable data={s.stale} /></section>
            <section className="space-y-2"><h3 className="font-bold text-ink">توزيع العملاء</h3><PipelineView data={s.pipeline} /></section>
          </div>
          <aside className="space-y-2">
            <h3 className="text-sm font-bold text-muted">التقارير السابقة</h3>
            <nav className="space-y-1">
              {reports.map((r) => (
                <Link prefetch={false} key={r.id} href={`/reports/daily?id=${r.id}`}
                      className={`block rounded-lg px-3 py-2 text-sm ${r.id === selectedId ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-ink hover:bg-zinc-50'}`}>
                  {day(r.report_date)}
                  <span className="ms-1 text-xs text-zinc-500">
                    {new Date(r.created_at).toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, hour: 'numeric', minute: '2-digit' })}
                    {r.source === 'manual' && ' · يدوي'}
                  </span>
                </Link>
              ))}
            </nav>
          </aside>
        </div>
      )}
    </div>
  )
}
