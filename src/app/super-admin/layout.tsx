import type { ReactNode } from 'react'
import { LogOut, ShieldCheck } from 'lucide-react'
import { LogoMark } from '@/components/brand/Logo'
import { logOut } from '@/app/actions/auth'
import { requirePlatformAdmin } from '@/lib/platform/server'
import { BRAND_NAME } from '@/lib/config/brand'
import SuperAdminNav from '@/components/platform/SuperAdminNav'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'لوحة المنصة', robots: { index: false, follow: false } }

/**
 * Platform owner panel. Separate shell from the tenant app (no tenant sidebar
 * or tenant data). Access: platform_admins only (middleware + this check +
 * every RPC re-checks in the database).
 */
export default async function SuperAdminLayout({ children }: { children: ReactNode }) {
  const { user } = await requirePlatformAdmin()

  return (
    <div className="min-h-screen bg-canvas" dir="rtl">
      {/* Platform console chrome: dark (#18181B) with the primary accent, so it
          never gets confused with a tenant workspace. Content stays light. */}
      <header className="sticky top-0 z-40 border-b-2 border-primary bg-console text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <LogoMark size={30} />
            <div className="leading-tight">
              <p className="flex items-center gap-1.5 text-sm font-bold text-white">
                {BRAND_NAME}
                <span className="inline-flex items-center gap-1 rounded-md bg-primary-solid px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  <ShieldCheck size={11} />
                  لوحة المنصة
                </span>
              </p>
              <p className="text-[11px] text-zinc-400">Super Admin</p>
            </div>
          </div>
          <SuperAdminNav />
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-zinc-400 sm:inline" dir="ltr">{user.email}</span>
            <form action={logOut}>
              <button
                type="submit"
                className="flex items-center gap-2 rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 transition hover:border-red-400 hover:text-red-300"
              >
                <LogOut size={15} />
                تسجيل الخروج
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  )
}
