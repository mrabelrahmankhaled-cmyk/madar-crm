import Link from 'next/link'
import { UploadCloud, Users, ArrowLeft } from 'lucide-react'

export const metadata = {
  title: 'مركز استيراد البيانات',
  description: 'إدارة واستيراد بيانات النظام المركزية.',
}

export default async function ImportHubPage() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
          <UploadCloud size={24} className="text-primary-ink" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-ink">استيراد البيانات</h1>
          <p className="text-sm text-muted">إضافة دفعات كبيرة من البيانات وتوزيعها داخل النظام بسهولة.</p>
        </div>
      </header>

      {/* ── Grid Layout ───────────────────────────────────────────────────── */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Leads Import Card */}
        <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-xl transition-all hover:border-primary-border hover:bg-zinc-50 hover:shadow-primary/10">
          
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary-ink ring-1 ring-inset ring-primary/20">
            <Users size={28} strokeWidth={1.5} />
          </div>

          <h3 className="mb-2 text-xl font-bold text-ink">استيراد العملاء المحتملين</h3>
          <p className="mb-8 flex-1 text-sm leading-relaxed text-zinc-700">
            استيراد قائمة عملاء جديدة من ملف CSV وتوزيعهم تلقائياً على فريق المبيعات بناءً على القواعد المحددة. 
            النظام يدعم تخصيص الحقول والتوزيع الذكي.
          </p>

          <Link prefetch={false} 
            href="/leads/import"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary-solid px-5 py-3 text-sm font-bold text-white shadow-lg shadow-primary/20 transition-all hover:bg-primary-solid-hover hover:shadow-primary/40"
          >
            بدء الاستيراد
            <ArrowLeft size={16} />
          </Link>
        </div>

      </div>
    </div>
  )
}
