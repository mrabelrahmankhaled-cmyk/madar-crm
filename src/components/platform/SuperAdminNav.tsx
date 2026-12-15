'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/super-admin', label: 'نظرة عامة والطلبات' },
  { href: '/super-admin/tenants', label: 'الشركات' },
  { href: '/super-admin/audit', label: 'سجل النشاط' },
]

export default function SuperAdminNav() {
  const pathname = usePathname()
  return (
    <nav className="flex gap-1 rounded-lg bg-white/5 p-1 text-sm ring-1 ring-white/10">
      {TABS.map((t) => {
        const active = t.href === '/super-admin' ? pathname === t.href : pathname.startsWith(t.href)
        return (
          <Link prefetch={false}
            key={t.href}
            href={t.href}
            className={`rounded-md px-3 py-1.5 font-semibold transition ${
              active ? 'bg-primary-solid text-white shadow-sm' : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
