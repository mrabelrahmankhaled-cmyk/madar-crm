import { redirect } from 'next/navigation'
import { getTenantAdmin, TenantAccessError } from '@/lib/supabase/tenant'
import { isCredentialsKeyConfigured } from '@/lib/whatsapp/credentials'
import { loadWhatsAppNumbers, loadWorkspaceMembers } from '@/lib/whatsapp/numbers'
import MetaNumbersClient from './MetaNumbersClient'
import AddonLocked from '@/components/whatsapp/AddonLocked'
import { getWhatsAppAddon } from '@/lib/whatsapp/addon'

/**
 * /settings/whatsapp: WhatsApp Cloud API numbers of the workspace (self-serve).
 * WhatsApp admins only. Secrets never reach the browser (hints only).
 */
export const dynamic = 'force-dynamic'

export default async function WhatsAppNumbersPage() {
  let ctx
  try {
    ctx = await getTenantAdmin()
  } catch (e) {
    if (e instanceof TenantAccessError) redirect('/login')
    throw e
  }

  const { data: isWaAdmin } = await (ctx.supabase as any).rpc('is_wa_super_admin')
  if (isWaAdmin !== true) {
    return (
      <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
        <div className="mx-auto max-w-3xl rounded-2xl border border-line bg-surface p-8 text-center">
          <h1 className="text-lg font-bold text-ink">أرقام واتساب</h1>
          <p className="mt-2 text-sm text-muted">إدارة أرقام واتساب متاحة لمسؤولي واتساب في الشركة فقط.</p>
        </div>
      </div>
    )
  }

  const addon = await getWhatsAppAddon(ctx.admin, ctx.tenantId)
  if (!addon.enabled) return <AddonLocked isAdmin />

  const [numbers, members] = await Promise.all([loadWhatsAppNumbers(ctx.admin), loadWorkspaceMembers(ctx.admin)])
  return (
    <MetaNumbersClient
      initialNumbers={numbers}
      members={members}
      keyConfigured={isCredentialsKeyConfigured()}
      maxNumbers={addon.maxNumbers}
    />
  )
}
