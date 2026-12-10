import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import SubscriptionBanner from '@/components/billing/SubscriptionBanner'
import { fetchMySubscription } from '@/lib/billing/subscription'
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
  const supabase = createClient()

  // ── 1. Auth check ──────────────────────────────────────────────────────────
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // ── 2. Role check ──────────────────────────────────────────────────────────
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role, roles:dynamic_role_id(name)')
    .eq('id', user.id)
    .single<any>()

  if (!profile) redirect('/locked')

  const subscription = await fetchMySubscription(supabase)

  const dynamicRoleName = profile?.roles?.name
  const isFullAdmin =
    profile?.role === 'ADMIN' ||
    profile?.role === 'DATA_MANAGER' ||
    dynamicRoleName === 'الرئيس التنفيذي'

  if (!profile || !isFullAdmin) {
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
          dynamicRoleName={profile.roles?.name}
        />

        {/* Scrollable page content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
