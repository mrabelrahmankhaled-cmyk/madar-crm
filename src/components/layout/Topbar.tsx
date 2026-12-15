'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { LogOut, ChevronDown, User, Loader2, Search } from 'lucide-react'
import { logOut } from '@/app/actions/auth'
import NotificationBell from './NotificationBell'
import type { AppRole } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Role display helpers
// ─────────────────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<AppRole, string> = {
  ADMIN:            'مدير النظام',
  SALES_SUPERVISOR: 'مشرف مبيعات',
  DATA_MANAGER:     'مدير بيانات',
  SALES_REP:        'موظف مبيعات',
}

const ROLE_BADGE_COLOR: Record<AppRole, string> = {
  ADMIN:            'bg-primary/15 text-primary-ink ring-primary/30',
  DATA_MANAGER:     'bg-blue-500/20 text-blue-700 ring-blue-500/30',
  SALES_SUPERVISOR: 'bg-violet-500/20 text-violet-700 ring-violet-500/30',
  SALES_REP:        'bg-emerald-500/20 text-emerald-700 ring-emerald-500/30',
}

// ─────────────────────────────────────────────────────────────────────────────
//  Avatar initials helper
// ─────────────────────────────────────────────────────────────────────────────

function getInitials(fullName: string): string {
  return fullName
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() ?? '')
    .join('')
}

// ─────────────────────────────────────────────────────────────────────────────
//  Props
// ─────────────────────────────────────────────────────────────────────────────

interface TopbarProps {
  userId: string
  fullName: string
  userRole: AppRole
  pageTitle?: string
  dynamicRoleName?: string
}

// ─────────────────────────────────────────────────────────────────────────────
//  Component
// ─────────────────────────────────────────────────────────────────────────────

export default function Topbar({
  userId,
  fullName,
  userRole,
  pageTitle,
  dynamicRoleName,
}: TopbarProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [isPending, startTransition]    = useTransition()

  function handleLogout() {
    startTransition(async () => {
      await logOut()
    })
  }

  const initials = getInitials(fullName || 'مستخدم')

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-6">

      {/* ── Left: Page title ────────────────────────────────────────────── */}
      <div>
        {pageTitle && (
          <h2 className="text-sm font-semibold text-ink">{pageTitle}</h2>
        )}
      </div>

      {/* ── Right: Notifications + User menu ────────────────────────────── */}
      <div className="flex items-center gap-3">

        {/* ── Search Trigger ────────────────────────────────────────────────── */}
        <button
          onClick={() => window.dispatchEvent(new Event('open-command-palette'))}
          className="flex items-center gap-2 rounded-xl border border-line bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-muted transition hover:bg-zinc-200 hover:text-ink"
          title="بحث سريع (Ctrl+K)"
        >
          <Search size={14} />
          <span className="hidden sm:inline">بحث سريع <kbd className="font-mono text-[10px] opacity-70">(Ctrl+K)</kbd></span>
        </button>

        {/* ── Notification Bell ──────────────────────────────────────────────── */}
        <NotificationBell userId={userId} />

        {/* Divider */}
        <div aria-hidden="true" className="h-5 w-px bg-zinc-200" />

        {/* ── User dropdown ──────────────────────────────────────────── */}
        <div className="relative">
          <button
            id="user-menu-btn"
            aria-haspopup="true"
            aria-expanded={dropdownOpen}
            aria-controls="user-dropdown"
            onClick={() => setDropdownOpen((v) => !v)}
            className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-zinc-100"
          >
            {/* Avatar */}
            <div
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-solid text-[11px] font-bold text-white"
            >
              {initials}
            </div>

            {/* Name + role */}
            <div className="hidden text-start sm:block">
              <p className="max-w-[120px] truncate text-xs font-semibold text-ink leading-none">
                {fullName || 'مستخدم'}
              </p>
              <p className="mt-0.5 text-[10px] text-zinc-500 leading-none">
                {dynamicRoleName || ROLE_LABELS[userRole]}
              </p>
            </div>

            <ChevronDown
              size={14}
              className={`text-zinc-500 transition-transform duration-150 ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {/* Dropdown panel */}
          {dropdownOpen && (
            <>
              {/* Click-away backdrop */}
              <div
                className="fixed inset-0 z-10"
                aria-hidden="true"
                onClick={() => setDropdownOpen(false)}
              />

              <div
                id="user-dropdown"
                role="menu"
                aria-labelledby="user-menu-btn"
                className="absolute end-0 top-full z-20 mt-2 w-60 overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-zinc-900/10 animate-slide-up"
              >
                {/* User info header */}
                <div className="border-b border-line px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-solid text-sm font-bold text-white">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {fullName || 'مستخدم'}
                      </p>
                      <span
                        className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${ROLE_BADGE_COLOR[userRole]}`}
                      >
                        {dynamicRoleName || ROLE_LABELS[userRole]}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Menu items */}
                <div className="py-1" dir="rtl">
                  <Link prefetch={false}
                    href="/settings/personal"
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-muted transition hover:bg-zinc-100 hover:text-ink"
                    onClick={() => setDropdownOpen(false)}
                  >
                    <User size={15} />
                    الملف الشخصي
                  </Link>

                  <div className="mx-3 my-1 h-px bg-zinc-100" role="separator" />

                  <button
                    role="menuitem"
                    id="logout-btn"
                    onClick={handleLogout}
                    disabled={isPending}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-red-700 transition hover:bg-red-500/10 hover:text-red-700 disabled:opacity-50"
                  >
                    {isPending ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <LogOut size={15} />
                    )}
                    {isPending ? 'جاري الخروج…' : 'تسجيل الخروج'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
