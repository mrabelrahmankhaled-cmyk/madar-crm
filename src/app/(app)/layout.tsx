import { redirect } from 'next/navigation'
import { getSessionContext, getSessionUser } from '@/lib/auth/session'
import AppShell, { urgentTaskCountFor } from '@/components/layout/AppShell'
import type { ReactNode } from 'react'

/**
 * App route group layout — all authenticated users (/leads, /tasks, /reports,
 * /whatsapp-inbox, /settings/team…). The shell itself is shared with the
 * (admin) group, so the sidebar is identical everywhere.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  // JWT verified locally; middleware already checked with the server.
  const user = await getSessionUser()
  if (!user) redirect('/login')

  // One round trip for role / permissions / subscription, in parallel with the badge.
  const [ctx, urgentTaskCount] = await Promise.all([getSessionContext(), urgentTaskCountFor(user.id)])

  // No visible profile = workspace locked (RLS hides it). Middleware normally
  // catches this first; /locked never redirects back here, so no loop.
  if (!ctx || !ctx.profile) redirect('/locked')

  return (
    <AppShell ctx={ctx} userId={user.id} urgentTaskCount={urgentTaskCount}>
      {children}
    </AppShell>
  )
}
