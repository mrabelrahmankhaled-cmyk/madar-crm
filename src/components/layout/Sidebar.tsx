'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Logo from '@/components/brand/Logo'
import {
  TrendingUp,
  Users,
  BarChart2,
  Settings2,
  ChevronLeft,
  CalendarCheck2,
  ShieldAlert,
  CreditCard,
  Sparkles,
  FileText,
  MessageCircle,
} from 'lucide-react'
import type { AppRole } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Nav link definitions
// ─────────────────────────────────────────────────────────────────────────────

const SIDEBAR_ROLE_LABELS: Record<string, string> = {
  ADMIN:            'مدير النظام',
  SALES_SUPERVISOR: 'مشرف مبيعات',
  DATA_MANAGER:     'مدير بيانات',
  SALES_REP:        'موظف مبيعات',
}

interface NavItem {
  labelAr:  string
  labelEn:  string
  href:     string
  icon:     React.ReactNode
  roles?:   AppRole[]
  /** If true, show the urgentTaskCount badge on this item */
  showBadge?: boolean
  /** Hidden from the mobile bottom bar (kept short); still in the desktop sidebar. */
  desktopOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  {
    labelAr: 'العملاء المحتملون',
    labelEn: 'Leads',
    href:    '/leads',
    icon:    <Users size={18} strokeWidth={1.75} />,
  },
  {
    labelAr:   'مهامي',
    labelEn:   'My Tasks',
    href:      '/tasks',
    icon:      <CalendarCheck2 size={18} strokeWidth={1.75} />,
    showBadge: true,
  },
  {
    labelAr: 'اسأل مدار',
    labelEn: 'Assistant',
    href:    '/assistant',
    icon:    <Sparkles size={18} strokeWidth={1.75} />,
    roles:   ['ADMIN', 'SALES_SUPERVISOR'],
  },
  {
    labelAr: 'التقرير اليومي',
    labelEn: 'Daily report',
    href:    '/reports/daily',
    icon:    <FileText size={18} strokeWidth={1.75} />,
    roles:   ['ADMIN'],
    desktopOnly: true,
  },
  {
    labelAr: 'التقارير',
    labelEn: 'Reports',
    href:    '/reports',
    icon:    <BarChart2 size={18} strokeWidth={1.75} />,
  },
  {
    labelAr: 'الإعدادات',
    labelEn: 'Settings',
    href:    '/settings',
    icon:    <Settings2 size={18} strokeWidth={1.75} />,
    roles:   ['ADMIN', 'DATA_MANAGER'],
  },
]

// ─────────────────────────────────────────────────────────────────────────────
//  Props
// ─────────────────────────────────────────────────────────────────────────────

interface SidebarProps {
  userRole:        AppRole
  /** Count of overdue + today's incomplete tasks — drives the notification badge */
  urgentTaskCount?: number
  dynamicRoleName?: string
  canManageUsers?: boolean
  /** view_whatsapp_chats, manage_whatsapp or legacy ADMIN */
  canUseWhatsApp?: boolean
}

// ─────────────────────────────────────────────────────────────────────────────
//  Component
// ─────────────────────────────────────────────────────────────────────────────

export default function Sidebar({
  userRole,
  urgentTaskCount = 0,
  dynamicRoleName,
  canManageUsers = false,
  canUseWhatsApp = false,
}: SidebarProps) {
  const pathname = usePathname()

  const isFullAdmin =
    userRole === 'ADMIN' ||
    userRole === 'DATA_MANAGER' ||
    dynamicRoleName === 'الرئيس التنفيذي'

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.href === '/settings') {
      return isFullAdmin
    }
    return !item.roles || item.roles.includes(userRole)
  })

  if (canUseWhatsApp) {
    // After "My tasks"
    visibleItems.splice(Math.min(2, visibleItems.length), 0, {
      labelAr: 'واتساب',
      labelEn: 'WhatsApp',
      href: '/whatsapp-inbox',
      icon: <MessageCircle size={18} strokeWidth={1.75} />,
    })
  }

  if (userRole === 'ADMIN') {
    visibleItems.push({
      labelAr: 'الاشتراك',
      labelEn: 'Billing',
      href: '/billing',
      icon: <CreditCard size={18} strokeWidth={1.75} />,
    })
  }

  if (!isFullAdmin && canManageUsers) {
    visibleItems.push({
      labelAr: 'فريق العمل',
      labelEn: 'Team',
      href: '/settings/team',
      icon: <Users size={18} strokeWidth={1.75} />,
    })
  }


  // Most specific match wins (so /reports/daily doesn't also light up /reports).
  const activeHref = visibleItems
    .filter((it) => pathname === it.href || (it.href !== '/' && pathname.startsWith(`${it.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href
  return (
    <>
      {/* ── Desktop Sidebar ──────────────────────────────────────────────── */}
      <aside
        className="hidden md:flex h-full w-64 shrink-0 flex-col border-e border-line bg-surface"
        dir="rtl"
      >
      {/* ── Logo ──────────────────────────────────────────────────────── */}
      <div className="flex items-center border-b border-line px-5 py-4">
        <Logo size="md" subtitle="إدارة العملاء والمبيعات" />
      </div>

      {/* ── Navigation ────────────────────────────────────────────────── */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <p className="mb-2 px-2 text-xs font-bold text-zinc-500">
          القائمة الرئيسية
        </p>
        <ul className="space-y-0.5" role="list">
          {visibleItems.map((item) => {
            const isActive = item.href === activeHref

            const badgeCount = item.showBadge ? urgentTaskCount : 0

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  // No background prefetch: every app page is rendered per request
                  // with its own DB queries, so prefetching the whole sidebar meant
                  // rendering ~9 pages on every load. A click shows loading.tsx at once.
                  prefetch={false}
                  aria-current={isActive ? 'page' : undefined}
                  className={[
                    'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150',
                    isActive
                      ? 'border-s-2 border-primary bg-zinc-100 text-primary-ink'
                      : 'text-muted hover:bg-zinc-100 hover:text-primary-ink',
                  ].join(' ')}
                >
                  {/* Icon */}
                  <span
                    className={
                      isActive
                        ? 'text-primary-ink'
                        : 'text-zinc-500 group-hover:text-primary-ink transition-colors'
                    }
                  >
                    {item.icon}
                  </span>

                  {/* Arabic label */}
                  <span className="flex-1 truncate">{item.labelAr}</span>

                  {/* Urgent badge (overdue + today) */}
                  {badgeCount > 0 && (
                    <span
                      aria-label={`${badgeCount} مهام عاجلة`}
                      className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white shadow-sm shadow-red-500/30 animate-pulse"
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}

                  {isActive && (
                    <ChevronLeft
                      size={14}
                      className="shrink-0 text-primary-ink"
                    />
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {/* ── Role badge at bottom ───────────────────────────────────────── */}
      <div className="border-t border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
          <span className="text-xs font-semibold text-zinc-500">
            {SIDEBAR_ROLE_LABELS[userRole] ?? userRole}
          </span>
        </div>
      </div>
      </aside>

      {/* ── Mobile Bottom Nav ────────────────────────────────────────────── */}
      <nav
        className="md:hidden fixed bottom-0 left-0 z-50 flex h-20 w-full items-center justify-around border-t border-line bg-surface/95 px-2 pb-1 shadow-[0_-8px_30px_rgba(0,0,0,0.4)] backdrop-blur-xl"
        dir="rtl"
      >
        {visibleItems.filter((item) => !item.desktopOnly).map((item) => {
          const isActive = item.href === activeHref
          const badgeCount = item.showBadge ? urgentTaskCount : 0

          return (
            <Link
              prefetch={false}
              key={item.href}
              href={item.href}
              className="relative flex flex-col items-center justify-center gap-1.5 px-3 py-1 transition-colors"
            >
              <div
                className={`flex h-8 w-14 items-center justify-center rounded-full transition-all duration-300 ${
                  isActive ? 'bg-primary/15' : 'bg-transparent'
                }`}
              >
                <span
                  className={
                    isActive
                      ? 'text-primary-ink'
                      : 'text-zinc-500 transition-colors hover:text-zinc-700'
                  }
                >
                  {item.icon}
                </span>
                {badgeCount > 0 && (
                  <span className="absolute -top-1 right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow-sm shadow-red-500/30">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-primary-ink' : 'text-zinc-500'
                }`}
              >
                {item.labelAr}
              </span>
            </Link>
          )
        })}
      </nav>
    </>
  )
}
