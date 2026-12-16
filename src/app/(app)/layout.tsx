import { redirect } from 'next/navigation'
import { can, getRequestSupabase, getSessionContext, getSessionUser } from '@/lib/auth/session'
import { appDateKey, endOfDayInAppTz } from '@/lib/format/locale'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import SubscriptionBanner from '@/components/billing/SubscriptionBanner'
import CommandPaletteClient from '@/components/layout/CommandPaletteClient'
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
  // ── Auth (JWT verified locally; middleware already checked with the server)
  const user = await getSessionUser()
  if (!user) redirect('/login')

  const supabase = getRequestSupabase()

  // ── One round trip for role / permissions / subscription, in parallel with
  //    the sidebar badge (overdue + due today, until 23:59:59 Cairo time).
  const endOfTodayIso = endOfDayInAppTz(appDateKey(new Date())) ?? new Date().toISOString()
  const [ctx, urgentTaskCount] = await Promise.all([
    getSessionContext(),
    (async () => {
      try {
        const { count } = await (supabase as any)
          .from('lead_tasks')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', user.id)
          .eq('is_completed', false)
          .lte('due_date', endOfTodayIso)
        return count ?? 0
      } catch {
        return 0 // badge is best-effort
      }
    })(),
  ])

  // No visible profile = workspace locked (RLS hides it). Middleware normally
  // catches this first; /locked never redirects back here, so no loop.
  const profile = ctx?.profile
  if (!ctx || !profile) redirect('/locked')

  const subscription = ctx.subscription
  const dynamicRoleName = profile.dynamic_role_name ?? undefined
  const isExecutive = dynamicRoleName === 'الرئيس التنفيذي' || dynamicRoleName === 'نائبة الرئيس التنفيذي'
  const canManageUsers = can(ctx, 'manage_users')
  const canUseWhatsApp = profile.role === 'ADMIN' || can(ctx, 'manage_whatsapp') || can(ctx, 'view_whatsapp_chats')

  // ── Render shell ──────────────────────────────────────────────────────────
  return (
    <div className="flex h-screen overflow-hidden bg-canvas" dir="rtl">
      <CommandPaletteClient />
      <Sidebar
        userRole={profile.role}
        urgentTaskCount={urgentTaskCount}
        dynamicRoleName={dynamicRoleName}
        canManageUsers={canManageUsers || isExecutive}
        canUseWhatsApp={canUseWhatsApp}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        <SubscriptionBanner sub={subscription} />
        <Topbar
          userId={user.id}
          fullName={profile.full_name}
          userRole={profile.role}
          dynamicRoleName={dynamicRoleName}
        />
        <main className="flex-1 overflow-y-auto pb-20 md:pb-0">
          {children}
        </main>
      </div>
    </div>
  )
}
