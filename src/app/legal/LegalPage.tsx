import Link from 'next/link'

/**
 * Shared layout for the public legal pages (privacy, terms, data deletion).
 * Arabic first, English below — Meta's review and many payment providers need
 * a publicly reachable English version.
 * TEMPLATE TEXT: have a lawyer review it before relying on it.
 */
export const COMPANY = {
  name: process.env.NEXT_PUBLIC_COMPANY_LEGAL_NAME || '[اسم الشركة القانوني]',
  nameEn: process.env.NEXT_PUBLIC_COMPANY_LEGAL_NAME || '[Company legal name]',
  email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@example.com',
  updated: '15 ديسمبر 2026',
  updatedEn: 'December 15, 2026',
}

export interface Section { h: string; p: (string | string[])[] }

function Body({ sections }: { sections: Section[] }) {
  return (
    <div className="space-y-6">
      {sections.map((s, i) => (
        <section key={i} className="space-y-2">
          <h2 className="text-lg font-bold text-ink">{s.h}</h2>
          {s.p.map((x, j) => Array.isArray(x)
            ? <ul key={j} className="ms-6 list-disc space-y-1 text-sm leading-7 text-ink">{x.map((li, k) => <li key={k}>{li}</li>)}</ul>
            : <p key={j} className="text-sm leading-7 text-ink">{x}</p>)}
        </section>
      ))}
    </div>
  )
}

export default function LegalPage({ title, titleEn, ar, en }: { title: string; titleEn: string; ar: Section[]; en: Section[] }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
          <Link href="/login" className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <img src="/icon.svg" alt="" width={28} height={28} /> مدار
          </Link>
          <nav className="flex gap-4 text-sm text-muted">
            <Link href="/privacy" className="hover:text-ink">الخصوصية</Link>
            <Link href="/terms" className="hover:text-ink">الشروط</Link>
            <Link href="/data-deletion" className="hover:text-ink">حذف البيانات</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-12 px-5 py-10">
        <article dir="rtl" lang="ar" className="space-y-6">
          <div>
            <h1 className="text-3xl font-extrabold text-ink">{title}</h1>
            <p className="mt-1 text-sm text-muted">آخر تحديث: {COMPANY.updated}</p>
          </div>
          <Body sections={ar} />
        </article>
        <hr className="border-line" />
        <article dir="ltr" lang="en" className="space-y-6 text-left">
          <div>
            <h1 className="text-3xl font-extrabold text-ink">{titleEn}</h1>
            <p className="mt-1 text-sm text-muted">Last updated: {COMPANY.updatedEn}</p>
          </div>
          <Body sections={en} />
        </article>
      </main>
      <footer className="border-t border-line py-6 text-center text-xs text-muted">
        © {new Date().getFullYear()} {COMPANY.nameEn} · <a href={`mailto:${COMPANY.email}`} className="hover:text-ink">{COMPANY.email}</a>
      </footer>
    </div>
  )
}
