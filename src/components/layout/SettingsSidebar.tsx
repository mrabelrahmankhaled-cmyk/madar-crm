'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  User,
  Users,
  Shield,
  Key,
  ClipboardList,
  LayoutTemplate,
  Upload,
  Download,
  Save,
  Trash2,
  HardDrive,
  Layers,
  Network
} from 'lucide-react'

// ─────────────────────────────────────────────────────────────────────────────
//  Settings Navigation Structure
// ─────────────────────────────────────────────────────────────────────────────

interface SettingsNavItem {
  label: string
  href: string
  icon: React.ReactNode
}

interface SettingsNavGroup {
  section: string
  items: SettingsNavItem[]
}

const SETTINGS_NAV: SettingsNavGroup[] = [
  {
    section: 'قسم عامة',
    items: [
      { label: 'الإعدادات الشخصية', href: '/settings/personal', icon: <User size={18} /> },
      { label: 'فريق العمل', href: '/settings/team', icon: <Users size={18} /> },
    ]
  },
  {
    section: 'التحكم الأمني والتنظيمي',
    items: [
      { label: 'الهيكل التنظيمي', href: '/settings/hierarchy', icon: <Network size={18} /> },
      { label: 'الأدوار والصلاحيات', href: '/settings/roles', icon: <Key size={18} /> },
      { label: 'سجل التدقيق', href: '/settings/audit', icon: <ClipboardList size={18} /> },
    ]
  },
  {
    section: 'التخصيص',
    items: [
      { label: 'الوحدات النمطية والحقول', href: '/settings/fields', icon: <LayoutTemplate size={18} /> },
      { label: 'مُنشئ التخطيط', href: '/settings/layouts', icon: <Layers size={18} /> },
    ]
  },
  {
    section: 'إدارة البيانات',
    items: [
      { label: 'استيراد', href: '/settings/import', icon: <Upload size={18} /> },
      { label: 'تصدير', href: '/settings/export', icon: <Download size={18} /> },
      { label: 'النسخ الاحتياطي للبيانات', href: '/settings/backup', icon: <Save size={18} /> },
      { label: 'سلة المحذوفات', href: '/settings/recycle-bin', icon: <Trash2 size={18} /> },
      { label: 'التخزين', href: '/settings/storage', icon: <HardDrive size={18} /> },
    ]
  }
]

export default function SettingsSidebar() {
  const pathname = usePathname()

  return (
    <aside className="w-64 flex-shrink-0 border-e border-line bg-surface overflow-y-auto" dir="rtl">
      <nav className="p-4 space-y-6">
        {SETTINGS_NAV.map((group) => (
          <div key={group.section}>
            <h3 className="mb-3 px-3 text-[11px] font-extrabold uppercase tracking-widest text-zinc-500">
              {group.section}
            </h3>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const isActive = pathname === item.href || pathname.startsWith(item.href + '/')
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      prefetch={false}
                      className={[
                        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-zinc-100 text-primary-ink'
                          : 'text-muted hover:bg-zinc-100 hover:text-primary-ink'
                      ].join(' ')}
                    >
                      <span className={isActive ? 'text-primary-ink' : 'text-zinc-500'}>
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  )
}
