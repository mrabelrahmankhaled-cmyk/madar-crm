import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import SubscriptionBanner from '@/components/billing/SubscriptionBanner'
import { fetchMySubscription } from '@/lib/billing/subscription'
import CommandPaletteClient from '@/components/layout/CommandPaletteClient'
import AdminAssistantClient from '@/components/chat/AdminAssistantClient'
import type { AppRole } from '@/types/database'
import type { ReactNode } from 'react'

/**
 * App route group layout — applies to all authenticated users.
 *
 * Covers: /leads, /tasks, /reports (and future non-admin routes).
 *
 * Responsibilities:
 *  1. Verify authentication — redirect to /login if not.
 *  2. Render the full app shell (Sidebar + Topbar) with role-aware navigation.
 *  3. Fetch urgent task count for sidebar badge (overdue + due today).
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const supabase = createClient()

  // ── Auth check ────────────────────────────────────────────────────────────
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // ── Resolve profile ───────────────────────────────────────────────────────
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role, roles:dynamic_role_id(name)')
    .eq('id', user.id)
    .single<any>()

  // No visible profile = workspace locked (RLS hides it). Middleware normally
  // catches this first; /locked never redirects back here, so no loop.
  if (!profile) redirect('/locked')

  const subscription = await fetchMySubscription(supabase)

  // ── Fetch urgent task count (overdue + due today) for sidebar badge ───────
  // Gracefully fails if the lead_tasks table doesn't exist yet.
  let urgentTaskCount = 0
  try {
    const endOfToday = new Date()
    endOfToday.setHours(23, 59, 59, 999)

    const { count } = await (supabase as any)
      .from('lead_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', user.id)
      .eq('is_completed', false)
      .lte('due_date', endOfToday.toISOString())

    urgentTaskCount = count ?? 0
  } catch {
    // Table may not exist yet — fail silently
  }

  const dynamicRoleName = profile.roles?.name
  const isExecutive = dynamicRoleName === 'الرئيس التنفيذي' || dynamicRoleName === 'نائبة الرئيس التنفيذي'
  const { data: canManageUsers } = await (supabase.rpc as any)('has_permission', { req_permission: 'manage_users' })

  // ── Render shell ──────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen overflow-hidden bg-canvas" dir="rtl">
      <CommandPaletteClient />
      <AdminAssistantClient userRole={profile.role} />
      <Sidebar
        userRole={profile.role}
        urgentTaskCount={urgentTaskCount}
        dynamicRoleName={dynamicRoleName}
        canManageUsers={!!canManageUsers || isExecutive}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <SubscriptionBanner sub={subscription} />
        <Topbar
          userId={user.id}
          fullName={profile.full_name}
          userRole={profile.role}
          dynamicRoleName={profile.roles?.name}
        />
        <main className="flex-1 overflow-y-auto pb-20 md:pb-0">
          {children}
        </main>
      </div>
    </div>
  )
}
