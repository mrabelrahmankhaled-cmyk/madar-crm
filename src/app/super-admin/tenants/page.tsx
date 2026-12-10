import { requirePlatformAdmin } from '@/lib/platform/server'
import TenantsDirectory from '@/components/platform/TenantsDirectory'
import type { TenantRow } from '@/lib/platform/format'

export const metadata = { title: 'الشركات — لوحة المنصة' }

export default async function SuperAdminTenants({
  searchParams,
}: {
  searchParams: { status?: string; ending?: string; q?: string }
}) {
  const { supabase } = await requirePlatformAdmin()
  const { data, error } = await supabase.rpc('admin_list_tenants')

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold text-ink">الشركات</h1>
      {error && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700">تعذّر تحميل الشركات.</p>
      )}
      <TenantsDirectory
        tenants={(data as TenantRow[]) ?? []}
        initialStatus={searchParams.status ?? 'all'}
        initialEnding={searchParams.ending === '3'}
        initialQuery={searchParams.q ?? ''}
      />
    </div>
  )
}
