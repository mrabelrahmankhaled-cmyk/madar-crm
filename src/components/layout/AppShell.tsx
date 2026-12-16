import { can, getRequestSupabase, type SessionContext } from '@/lib/auth/session'
import { appDateKey, endOfDayInAppTz } from '@/lib/format/locale'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import SubscriptionBanner from '@/components/billing/SubscriptionBanner'
import CommandPaletteClient from '@/components/layout/CommandPaletteClient'
import type { ReactNode } from 'react'

/**
 * The one app shell (sidebar + topbar + banner) used by BOTH route groups:
 * (app) (leads, tasks, reports, inbox, /settings/team…) and (admin) (the
 * /settings hub, fields, import, export…). Keeping a single source means the
 * sidebar shows the same links (واتساب, task badge…) on every page, instead of
 * each layout passing its own subset of props.
 */
/** Sidebar badge: overdue + due today (until 23:59:59 Cairo time). Best-effort;
 *  layouts start it in parallel with getSessionContext(). */
export async function urgentTaskCountFor(userId: string): Promise<number> {
  try {
    const endOfTodayIso = endOfDayInAppTz(appDateKey(new Date())) ?? new Date().toISOString()
    const { count } = await (getRequestSupabase() as any)
      .from('lead_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', userId)
      .eq('is_completed', false)
      .lte('due_date', endOfTodayIso)
    return count ?? 0
  } catch {
    return 0
  }
}

export default function AppShell({
  ctx,
  userId,
  urgentTaskCount,
  children,
}: {
  ctx: SessionContext
  userId: string
  urgentTaskCount: number
  children: ReactNode
}) {
  const profile = ctx.profile!

  const dynamicRoleName = profile.dynamic_role_name ?? undefined
  const isExecutive = dynamicRoleName === 'الرئيس التنفيذي' || dynamicRoleName === 'نائبة الرئيس التنفيذي'
  const canManageUsers = can(ctx, 'manage_users') || isExecutive
  // Shown whether or not the paid add-on is on: when it is off the link opens
  // the locked "ميزة مدفوعة" screen, so the feature stays discoverable.
  const canUseWhatsApp = profile.role === 'ADMIN' || can(ctx, 'manage_whatsapp') || can(ctx, 'view_whatsapp_chats')

  return (
    <div className="flex h-screen overflow-hidden bg-canvas" dir="rtl">
      <CommandPaletteClient />
      <Sidebar
        userRole={profile.role}
        urgentTaskCount={urgentTaskCount}
        dynamicRoleName={dynamicRoleName}
        canManageUsers={canManageUsers}
        canUseWhatsApp={canUseWhatsApp}
      />
      <div className="flex flex-1 flex-col overflow-hidden">
        <SubscriptionBanner sub={ctx.subscription} />
        <Topbar
          userId={userId}
          fullName={profile.full_name}
          userRole={profile.role}
          dynamicRoleName={dynamicRoleName}
        />
        <main className="flex-1 overflow-y-auto pb-20 md:pb-0">{children}</main>
      </div>
    </div>
  )
}
