import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  User,
  Users,
  Shield,
  Key,
  ClipboardList,
  LayoutTemplate,
  Layers,
  Upload,
  Download,
  Save,
  Trash2,
  HardDrive,
  Settings,
  Palette,
  ArrowRightLeft,
  Network,
  CreditCard,
  MessageCircle,
  Lock,
} from 'lucide-react'

import { createClient } from '@/lib/supabase/server'
import { can, getSessionContext } from '@/lib/auth/session'
import type { AppRole } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Settings Navigation Structure
// ─────────────────────────────────────────────────────────────────────────────

interface SettingsNavItem {
  label: string
  description: string
  href: string
  icon: React.ReactNode
  roles?: AppRole[] // If omitted, default to ADMIN only
}

interface SettingsNavGroup {
  section: string
  items: SettingsNavItem[]
}

const SETTINGS_NAV: SettingsNavGroup[] = [
  {
    section: 'قسم عامة',
    items: [
      { label: 'الإعدادات الشخصية', description: 'تعديل الملف الشخصي والتفضيلات.', href: '/settings/personal', icon: <User size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'فريق العمل', description: 'إضافة المستخدمين وتخصيص هيكل الفريق وإدارته.', href: '/settings/team', icon: <Users size={24} />, roles: ['ADMIN'] },
      { label: 'الاشتراك والفوترة', description: 'باقتك الحالية، عدد المستخدمين، وطلبات التجديد والترقية.', href: '/billing', icon: <CreditCard size={24} />, roles: ['ADMIN'] },
    ]
  },
  {
    section: 'التحكم الأمني والتنظيمي',
    items: [
      { label: 'الهيكل التنظيمي', description: 'تأسيس فروع وفرق الشركة (الدولة، الفرع، الفريق).', href: '/settings/hierarchy', icon: <Network size={24} />, roles: ['ADMIN'] },
      { label: 'الأدوار والصلاحيات', description: 'تحديد المناصب والصلاحيات التفصيلية.', href: '/settings/roles', icon: <Key size={24} />, roles: ['ADMIN'] },
      { label: 'سجل التدقيق', description: 'مراقبة جميع التغييرات في النظام.', href: '/settings/audit', icon: <ClipboardList size={24} />, roles: ['ADMIN'] },
    ]
  },
  {
    section: 'التخصيص',
    items: [
      { label: 'الحقول المخصصة', description: 'إنشاء حقول جديدة للوحدات.', href: '/settings/fields', icon: <LayoutTemplate size={24} />, roles: ['ADMIN'] },
      { label: 'مُنشئ التخطيط', description: 'تخصيص ترتيب الحقول والأقسام.', href: '/settings/layouts', icon: <Layers size={24} />, roles: ['ADMIN'] },
    ]
  },
  {
    section: 'إدارة البيانات',
    items: [
      { label: 'استيراد', description: 'استيراد البيانات من ملفات خارجية.', href: '/settings/import', icon: <Upload size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'سجل الاستيراد', description: 'تتبع ومراجعة الاستيرادات السابقة والتراجع عنها.', href: '/settings/import-history', icon: <ClipboardList size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'نقل الملكية الشامل', description: 'نقل جميع عملاء موظف إلى موظف آخر دفعة واحدة.', href: '/settings/mass-transfer', icon: <ArrowRightLeft size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'تصدير', description: 'تصدير البيانات لاستخدامها لاحقاً.', href: '/settings/export', icon: <Download size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'النسخ الاحتياطي', description: 'إنشاء نسخة احتياطية من بياناتك.', href: '/settings/backup', icon: <Save size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'سلة المحذوفات', description: 'استعادة أو حذف نهائي للسجلات.', href: '/settings/recycle-bin', icon: <Trash2 size={24} />, roles: ['ADMIN', 'DATA_MANAGER'] },
      { label: 'التخزين', description: 'إدارة مساحة التخزين والملفات.', href: '/settings/storage', icon: <HardDrive size={24} />, roles: ['ADMIN'] },
    ]
  }
]

export const metadata = {
  title: 'الإعدادات',
  description: 'لوحة تحكم الإعدادات لضبط خيارات النظام.',
}

export default async function SettingsDashboard() {
  // Same request-cached context the (admin) layout already loaded: role, role
  // name and permissions, without another profile / has_permission round trip.
  const ctx = await getSessionContext()
  const role = ctx?.profile?.role || 'SALES_REP'
  const dynamicRoleName = ctx?.profile?.dynamic_role_name
  const isFullAdmin = role === 'ADMIN' || role === 'DATA_MANAGER' || dynamicRoleName === 'الرئيس التنفيذي'
  const canManageUsers = can(ctx, 'manage_users')

  // Users who only have user management access (e.g. Deputy CEO / HR) are redirected straight to Team management
  if (!isFullAdmin && canManageUsers) {
    redirect('/settings/team')
  }

  const supabase = createClient()
  const [{ data: isWaAdmin }, { data: waAddon }] = await Promise.all([
    // Same rule as /settings/whatsapp itself: legacy ADMIN or manage_whatsapp.
    (supabase.rpc as any)('is_wa_super_admin'),
    (supabase.rpc as any)('my_whatsapp_addon'),
  ])
  const wa = (waAddon ?? null) as { enabled?: boolean; max_numbers?: number; used_numbers?: number } | null
  const waEnabled = !!wa?.enabled
  const waUsed = Number(wa?.used_numbers ?? 0)
  const waMax = Number(wa?.max_numbers ?? 0)

  return (
    <div className="mx-auto max-w-6xl space-y-10 pb-20 p-8">
      <header className="flex items-center gap-4 border-b border-line pb-6">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
          <Settings size={24} className="text-primary-ink" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-ink">إعدادات النظام</h1>
          <p className="text-sm text-muted">تحكم كامل في جميع أجزاء النظام والتخصيصات من مكان واحد.</p>
        </div>
      </header>

      {isWaAdmin === true && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-ink">قنوات التواصل</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Link prefetch={false}
              href="/settings/whatsapp"
              data-testid="settings-whatsapp-card"
              className="group flex flex-col gap-3 rounded-xl border border-line bg-surface p-5 transition-all hover:-translate-y-1 hover:border-primary/50 hover:bg-zinc-100 hover:shadow-lg hover:shadow-primary/10"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-canvas text-primary-ink transition-colors group-hover:bg-primary-hover group-hover:text-white">
                  <MessageCircle size={24} />
                </div>
                {waEnabled ? (
                  <span data-testid="settings-whatsapp-badge" className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-500/30">
                    مفعّلة · {waUsed} من {waMax}
                  </span>
                ) : (
                  <span data-testid="settings-whatsapp-badge" className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-amber-500/30">
                    <Lock size={11} />مقفلة · ميزة مدفوعة
                  </span>
                )}
              </div>
              <div>
                <h3 className="mb-1 text-base font-semibold text-ink transition-colors group-hover:text-primary-ink">
                  أرقام واتساب (Meta API)
                </h3>
                <p className="text-xs leading-relaxed text-muted">
                  {!waEnabled
                    ? 'ربط أرقام WhatsApp Business الرسمية. تحتاج تفعيل باقة واتساب.'
                    : waUsed === 0
                      ? 'لم يُربط أي رقم بعد. اربط رقم شركتك لتبدأ استقبال المحادثات.'
                      : 'إدارة الأرقام المربوطة وبيانات Meta والـ Webhook.'}
                </p>
              </div>
            </Link>
          </div>
        </section>
      )}

      {SETTINGS_NAV.map((group) => {
        const visibleItems = group.items.filter((item) => {
          if (item.href === '/settings/team') {
            return isFullAdmin || !!canManageUsers
          }
          return item.roles ? item.roles.includes(role) : role === 'ADMIN'
        })
        if (visibleItems.length === 0) return null

        return (
          <section key={group.section} className="space-y-4">
            <h2 className="text-lg font-bold text-ink">{group.section}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleItems.map((item) => (
                <Link prefetch={false}
                  key={item.href}
                  href={item.href}
                  className="group flex flex-col gap-3 rounded-xl border border-line bg-surface p-5 transition-all hover:-translate-y-1 hover:border-primary/50 hover:bg-zinc-100 hover:shadow-lg hover:shadow-primary/10"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-canvas text-primary-ink transition-colors group-hover:bg-primary-hover group-hover:text-white">
                    {item.icon}
                  </div>
                  <div>
                    <h3 className="mb-1 text-base font-semibold text-ink transition-colors group-hover:text-primary-ink">
                      {item.label}
                    </h3>
                    <p className="text-xs leading-relaxed text-muted">
                      {item.description}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
