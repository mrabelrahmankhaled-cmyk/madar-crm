import { redirect } from 'next/navigation'
import { getSessionContext, getSessionUser } from '@/lib/auth/session'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import SubscriptionBanner from '@/components/billing/SubscriptionBanner'
import type { AppRole } from '@/types/database'
import type { ReactNode } from 'react'

/**
 * Admin route group layout.
 *
 * Responsibilities:
 *  1. Verify the user is authenticated — redirect to /login if not.
 *  2. Verify the user has ADMIN role — redirect to /leads if not.
 *  3. Render the full app shell (Sidebar + Topbar + content area) around
 *     any (admin) child pages.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  // ── 1. Auth check (JWT verified locally; middleware already checked) ──────
  const user = await getSessionUser()
  if (!user) redirect('/login')

  // ── 2. Role check (one round trip: profile + role + subscription) ─────────
  const ctx = await getSessionContext()
  const profile = ctx?.profile
  if (!ctx || !profile) redirect('/locked')

  const subscription = ctx.subscription
  const dynamicRoleName = profile.dynamic_role_name ?? undefined
  const isFullAdmin =
    profile.role === 'ADMIN' ||
    profile.role === 'DATA_MANAGER' ||
    dynamicRoleName === 'الرئيس التنفيذي'

  if (!isFullAdmin) {
    redirect('/leads')
  }

  // ── 3. Render shell ────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen overflow-hidden bg-canvas" dir="rtl">
      {/* Fixed sidebar */}
      <Sidebar
        userRole={profile.role}
        dynamicRoleName={dynamicRoleName}
        canManageUsers={true}
      />

      {/* Main content area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <SubscriptionBanner sub={subscription} />
        <Topbar
          userId={user.id}
          fullName={profile.full_name}
          userRole={profile.role}
          dynamicRoleName={dynamicRoleName}
        />

        {/* Scrollable page content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
