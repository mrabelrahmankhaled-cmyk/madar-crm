import { redirect } from 'next/navigation'
import { getTenantAdmin, TenantAccessError } from '@/lib/supabase/tenant'
import { waPermissions } from '@/lib/whatsapp/chatAccess'
import InboxClient from './InboxClient'
import AddonLocked from '@/components/whatsapp/AddonLocked'
import { getWhatsAppAddon } from '@/lib/whatsapp/addon'
import { CHAT_SELECT, type Chat } from './types'

/**
 * /whatsapp-inbox: chats the user may see (RLS: WhatsApp admin, company-wide
 * view, or lead owner / assignee in their scope). Sending goes through
 * /api/whatsapp/send; the browser never writes chats or messages.
 */
export const dynamic = 'force-dynamic'

export default async function WhatsAppInboxPage() {
  let ctx
  try {
    ctx = await getTenantAdmin()
  } catch (e) {
    if (e instanceof TenantAccessError) redirect('/login')
    throw e
  }
  const perms = await waPermissions(ctx.supabase)
  if (!perms.view) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas p-8" dir="rtl">
        <div className="max-w-md rounded-2xl border border-line bg-surface p-8 text-center">
          <h1 className="text-lg font-bold text-ink">محادثات واتساب</h1>
          <p className="mt-2 text-sm text-muted">ليس لديك صلاحية مشاهدة محادثات واتساب. اطلبها من مدير النظام.</p>
        </div>
      </div>
    )
  }

  if (!(await getWhatsAppAddon(ctx.admin, ctx.tenantId)).enabled) return <AddonLocked isAdmin={perms.waAdmin} />

  const [{ data: chats }, { data: members }] = await Promise.all([
    (ctx.supabase as any)
      .from('chats')
      .select(CHAT_SELECT)
      .eq('is_archived', false)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(100),
    // Names only, for "ردّ بواسطة" / assignee labels.
    (ctx.admin as any).from('profiles').select('id, full_name'),
  ])

  return (
    <InboxClient
      initialChats={(chats ?? []) as Chat[]}
      viewer={{
        userId: ctx.user.id,
        tenantId: ctx.tenantId,
        canReply: perms.reply,
        canConvert: perms.addClients,
        members: Object.fromEntries(((members ?? []) as any[]).map((m) => [m.id, m.full_name || 'بدون اسم'])),
      }}
    />
  )
}
