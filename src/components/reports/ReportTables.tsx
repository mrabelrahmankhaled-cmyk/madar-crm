import Link from 'next/link'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

/* Presentational tables for manager reports. Data comes straight from the
   mgr_* SQL functions (numbers are never produced by the AI model). */

const n = (v: unknown) => Number(v ?? 0).toLocaleString(APP_LOCALE)
const when = (iso?: string | null, withDate = true) =>
  iso
    ? new Date(iso).toLocaleString(APP_LOCALE, {
        timeZone: APP_TIME_ZONE,
        ...(withDate ? { day: 'numeric', month: 'short' } : {}),
        hour: 'numeric', minute: '2-digit',
      })
    : '—'

const th = 'px-3 py-2 text-start text-xs font-semibold text-muted whitespace-nowrap'
const td = 'px-3 py-2 text-sm text-ink whitespace-nowrap'
const wrap = 'overflow-x-auto rounded-xl border border-line bg-surface'

const INTEREST: Record<string, { label: string; cls: string }> = {
  hot:  { label: 'ساخن', cls: 'bg-red-50 text-red-700' },
  warm: { label: 'دافئ', cls: 'bg-amber-50 text-amber-800' },
  cold: { label: 'بارد', cls: 'bg-sky-50 text-sky-800' },
}
const EVENT: Record<string, string> = {
  call: 'مكالمة', note: 'ملاحظة', status_change: 'تغيير حالة', transfer: 'تحويل عميل', lead_created: 'إضافة عميل', task_done: 'إنجاز مهمة',
}
const CALL: Record<string, string> = { ANSWERED: 'تم الرد', NO_ANSWER: 'لم يرد', BUSY: 'مشغول' }

function Empty({ text = 'لا توجد بيانات.' }: { text?: string }) {
  return <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-sm text-muted">{text}</p>
}

export function ActivityTable({ data }: { data: any }) {
  const rows: any[] = data?.employees ?? []
  if (!rows.length) return <Empty />
  const t = data?.totals ?? {}
  return (
    <div className={wrap}>
      <table className="w-full">
        <thead className="bg-subtle">
          <tr>
            <th className={th}>الموظف</th><th className={th}>مكالمات</th><th className={th}>تم الرد</th>
            <th className={th}>ملاحظات</th><th className={th}>تغيير حالة</th><th className={th}>عملاء جدد</th>
            <th className={th}>مهام منجزة</th><th className={th}>مهام متأخرة</th><th className={th}>آخر نشاط</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => {
            const idle = !r.last_activity_at
            return (
              <tr key={r.id} className={idle ? 'bg-amber-50/60' : ''}>
                <td className={`${td} font-semibold`}>{r.full_name}{!r.is_active && <span className="ms-1 text-xs text-zinc-500">(موقوف)</span>}</td>
                <td className={td}>{n(r.calls)}</td>
                <td className={td}>{n(r.calls_answered)}</td>
                <td className={td}>{n(r.notes)}</td>
                <td className={td}>{n(r.status_changes)}</td>
                <td className={td}>{n(r.leads_created)}</td>
                <td className={td}>{n(r.tasks_done)}</td>
                <td className={`${td} ${Number(r.tasks_overdue) > 0 ? 'font-semibold text-red-700' : ''}`}>{n(r.tasks_overdue)}</td>
                <td className={`${td} ${idle ? 'text-amber-800' : 'text-muted'}`}>{idle ? 'لا نشاط' : when(r.last_activity_at)}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-line bg-subtle">
          <tr>
            <td className={`${td} font-bold`}>الإجمالي</td>
            <td className={`${td} font-bold`}>{n(t.calls)}</td><td className={`${td} font-bold`}>{n(t.calls_answered)}</td>
            <td className={`${td} font-bold`}>{n(t.notes)}</td><td className={`${td} font-bold`}>{n(t.status_changes)}</td>
            <td className={`${td} font-bold`}>{n(t.leads_created)}</td><td className={`${td} font-bold`}>{n(t.tasks_done)}</td>
            <td className={`${td} font-bold`}>{n(t.tasks_overdue)}</td>
            <td className={`${td} text-muted`}>{n(t.active_employees)} من {n(t.employees)} نشطون</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function StatusChangesView({ data }: { data: any }) {
  if (!data || Number(data.total) === 0) return <Empty text="لا توجد تغييرات حالة في هذه الفترة." />
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">الإجمالي: <span className="font-bold text-ink">{n(data.total)}</span> تغيير</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={wrap}>
          <table className="w-full">
            <thead className="bg-subtle"><tr><th className={th}>من</th><th className={th}>إلى</th><th className={th}>العدد</th></tr></thead>
            <tbody className="divide-y divide-line">
              {(data.by_transition ?? []).map((r: any, i: number) => (
                <tr key={i}><td className={td}>{r.from_status}</td><td className={td}>{r.to_status}</td><td className={td}>{n(r.count)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={wrap}>
          <table className="w-full">
            <thead className="bg-subtle"><tr><th className={th}>الموظف</th><th className={th}>التغييرات</th></tr></thead>
            <tbody className="divide-y divide-line">
              {(data.by_employee ?? []).map((r: any, i: number) => (
                <tr key={i}><td className={td}>{r.employee}</td><td className={td}>{n(r.count)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {(data.recent ?? []).length > 0 && (
        <div className={wrap}>
          <table className="w-full">
            <thead className="bg-subtle"><tr><th className={th}>الوقت</th><th className={th}>العميل</th><th className={th}>التغيير</th><th className={th}>بواسطة</th></tr></thead>
            <tbody className="divide-y divide-line">
              {data.recent.map((r: any, i: number) => (
                <tr key={i}>
                  <td className={`${td} text-muted`}>{when(r.created_at)}</td>
                  <td className={td}>{r.lead_id ? <Link prefetch={false} href={`/leads/${r.lead_id}`} className="text-primary-ink hover:underline">{r.lead_name ?? '—'}</Link> : r.lead_name ?? '—'}</td>
                  <td className={td}>{r.from_status ?? '—'} ← {r.to_status ?? '—'}</td>
                  <td className={td}>{r.changed_by_name ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function TimelineView({ data }: { data: any }) {
  const ev: any[] = data?.events ?? []
  if (!ev.length) return <Empty text="لا يوجد نشاط مسجّل لهذا الموظف في هذه الفترة." />
  return (
    <div className={wrap}>
      <table className="w-full">
        <thead className="bg-subtle"><tr><th className={th}>الوقت</th><th className={th}>النشاط</th><th className={th}>العميل</th><th className={th}>التفاصيل</th></tr></thead>
        <tbody className="divide-y divide-line">
          {ev.map((e, i) => (
            <tr key={i}>
              <td className={`${td} text-muted`}>{when(e.at)}</td>
              <td className={td}>{EVENT[e.type] ?? e.type}</td>
              <td className={td}>{e.lead_id ? <Link prefetch={false} href={`/leads/${e.lead_id}`} className="text-primary-ink hover:underline">{e.lead_name ?? '—'}</Link> : e.lead_name ?? '—'}</td>
              <td className="max-w-[28rem] px-3 py-2 text-sm text-ink">{[CALL[e.detail] ?? e.detail, e.extra].filter(Boolean).join(' — ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StaleLeadsTable({ data }: { data: any }) {
  const rows: any[] = data?.leads ?? []
  if (!rows.length) return <Empty text="لا يوجد عملاء دون متابعة. ممتاز." />
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">
        <span className="font-bold text-ink">{n(data.total)}</span> عميل دون متابعة منذ {n(data.days)} أيام أو أكثر
        {Number(data.hot) > 0 && <>، منهم <span className="font-bold text-red-700">{n(data.hot)}</span> ساخن</>}
      </p>
      <div className={wrap}>
        <table className="w-full">
          <thead className="bg-subtle"><tr><th className={th}>العميل</th><th className={th}>الحالة</th><th className={th}>المسؤول</th><th className={th}>الاهتمام</th><th className={th}>منذ</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.lead_id}>
                <td className={td}><Link prefetch={false} href={`/leads/${r.lead_id}`} className="text-primary-ink hover:underline">{r.lead_name}</Link></td>
                <td className={td}>{r.lead_status ?? '—'}</td>
                <td className={td}>{r.owner ?? '—'}</td>
                <td className={td}>{r.interest ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${INTEREST[r.interest]?.cls}`}>{INTEREST[r.interest]?.label}</span> : '—'}</td>
                <td className={td}>{n(r.days_since)} يوم</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function PipelineView({ data }: { data: any }) {
  if (!data) return <Empty />
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className={wrap}>
        <table className="w-full">
          <thead className="bg-subtle"><tr><th className={th}>الحالة الحالية</th><th className={th}>عدد العملاء</th></tr></thead>
          <tbody className="divide-y divide-line">
            {(data.by_status ?? []).map((r: any, i: number) => (<tr key={i}><td className={td}>{r.status}</td><td className={td}>{n(r.count)}</td></tr>))}
          </tbody>
          <tfoot className="border-t border-line bg-subtle"><tr><td className={`${td} font-bold`}>الإجمالي</td><td className={`${td} font-bold`}>{n(data.total)}</td></tr></tfoot>
        </table>
      </div>
      <div className={wrap}>
        <table className="w-full">
          <thead className="bg-subtle"><tr><th className={th}>مصدر العملاء الجدد</th><th className={th}>العدد</th></tr></thead>
          <tbody className="divide-y divide-line">
            {(data.new_by_source ?? []).map((r: any, i: number) => (<tr key={i}><td className={td}>{r.source}</td><td className={td}>{n(r.count)}</td></tr>))}
          </tbody>
          <tfoot className="border-t border-line bg-subtle"><tr><td className={`${td} font-bold`}>عملاء جدد في الفترة</td><td className={`${td} font-bold`}>{n(data.new_leads)}</td></tr></tfoot>
        </table>
      </div>
    </div>
  )
}

/** Minimal, safe renderer for the model's answer: "- " bullets and **bold**. */
export function AnswerText({ text }: { text: string }) {
  const lines = text.split('\n')
  const blocks: JSX.Element[] = []
  let list: string[] = []
  const inline = (s: string, key: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**')
        ? <strong key={`${key}-${i}`} className="font-bold text-ink">{part.slice(2, -2)}</strong>
        : <span key={`${key}-${i}`}>{part.replace(/^#+\s*/, '')}</span>)
  const flush = () => {
    if (list.length) {
      blocks.push(<ul key={`ul-${blocks.length}`} className="ms-5 list-disc space-y-1">{list.map((l, i) => <li key={i}>{inline(l, `li${blocks.length}-${i}`)}</li>)}</ul>)
      list = []
    }
  }
  lines.forEach((raw, idx) => {
    const line = raw.trim()
    if (/^[-*•]\s+/.test(line)) { list.push(line.replace(/^[-*•]\s+/, '')); return }
    flush()
    if (line) blocks.push(<p key={`p-${idx}`}>{inline(line, `p${idx}`)}</p>)
  })
  flush()
  return <div className="space-y-2 text-sm leading-7 text-ink">{blocks}</div>
}
