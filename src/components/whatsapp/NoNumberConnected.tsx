import Link from 'next/link'
import { MessageCircle, PlugZap } from 'lucide-react'

/**
 * /whatsapp-inbox when the paid add-on is on but the workspace has no active
 * WhatsApp number yet. WhatsApp admins get a direct link to the setup page;
 * everyone else is told who can connect one.
 * variant="page": no chats at all (full empty state).
 * variant="banner": old chats exist (e.g. the number was deactivated) — keep
 * the inbox readable and show a slim notice above it.
 */
export default function NoNumberConnected({ isAdmin, variant }: { isAdmin: boolean; variant: 'page' | 'banner' }) {
  const action = isAdmin ? (
    <Link
      href="/settings/whatsapp"
      prefetch={false}
      data-testid="connect-number-cta"
      className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white hover:bg-primary-solid-hover"
    >
      <PlugZap size={16} />ربط رقم واتساب الآن
    </Link>
  ) : null

  if (variant === 'banner') {
    return (
      <div data-testid="no-number-banner" className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900" dir="rtl">
        <span>لا يوجد رقم واتساب نشط حاليًا، لذلك لن تصل رسائل جديدة ولا يمكن الإرسال.{!isAdmin && ' اطلب من مسؤول واتساب في شركتك ربط رقم.'}</span>
        {action}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-[60vh] items-center justify-center bg-canvas p-6" dir="rtl">
      <div data-testid="no-number-connected" className="w-full max-w-lg rounded-2xl border border-line bg-surface p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft ring-1 ring-primary/20">
          <MessageCircle size={24} className="text-primary-ink" />
        </div>
        <h1 className="text-xl font-bold text-ink">لم يتم ربط رقم واتساب بعد</h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          {isAdmin
            ? 'باقة واتساب مفعّلة لشركتك. اربط رقم WhatsApp Business الخاص بشركتك من إعدادات واتساب، وبعدها تظهر محادثات العملاء هنا تلقائيًا.'
            : 'باقة واتساب مفعّلة، لكن لم يُربط رقم بعد. اطلب من مسؤول واتساب في شركتك ربط رقم الشركة، وبعدها تظهر المحادثات هنا.'}
        </p>
        {action && <div className="mt-6 flex justify-center">{action}</div>}
      </div>
    </div>
  )
}
