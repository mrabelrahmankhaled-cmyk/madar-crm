import { redirect } from 'next/navigation'
import { getSessionContext, getSessionUser } from '@/lib/auth/session'
import AppShell, { urgentTaskCountFor } from '@/components/layout/AppShell'
import type { ReactNode } from 'react'

/**
 * Admin route group layout (/settings hub, fields, layouts, import, export…).
 *  1. Authenticated — else /login.
 *  2. Full admin (ADMIN, DATA_MANAGER or CEO) — else /leads.
 *  3. Same shell as the (app) group, so the sidebar (واتساب link, task badge,
 *     Ctrl+K) does not change when moving between the two groups.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser()
  if (!user) redirect('/login')

  const [ctx, urgentTaskCount] = await Promise.all([getSessionContext(), urgentTaskCountFor(user.id)])
  const profile = ctx?.profile
  if (!ctx || !profile) redirect('/locked')

  const isFullAdmin =
    profile.role === 'ADMIN' ||
    profile.role === 'DATA_MANAGER' ||
    profile.dynamic_role_name === 'الرئيس التنفيذي'
  if (!isFullAdmin) redirect('/leads')

  return (
    <AppShell ctx={ctx} userId={user.id} urgentTaskCount={urgentTaskCount}>
      {children}
    </AppShell>
  )
}
