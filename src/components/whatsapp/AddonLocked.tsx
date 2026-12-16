import Link from 'next/link'
import { Lock, MessageCircle } from 'lucide-react'

/** Shown instead of WhatsApp screens while the paid add-on is off. */
export default function AddonLocked({ isAdmin }: { isAdmin: boolean }) {
  const contact = process.env.NEXT_PUBLIC_SALES_CONTACT_URL?.trim()
  return (
    <div className="flex h-full min-h-[60vh] items-center justify-center bg-canvas p-6" dir="rtl">
      <div data-testid="addon-locked" className="w-full max-w-lg rounded-2xl border border-line bg-surface p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 ring-1 ring-amber-500/30">
          <Lock size={24} className="text-amber-700" />
        </div>
        <h1 className="text-xl font-bold text-ink">ميزة مدفوعة: تواصل لتفعيل باقة واتساب</h1>
        <p className="mt-3 text-sm leading-7 text-muted">
          اربط أرقام WhatsApp Business الرسمية برقم شركتك، وتابع وردّ على محادثات العملاء من داخل مدار مع القوالب المعتمدة وتوزيع المحادثات على الفريق.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {contact && (
            <a href={contact} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white hover:bg-primary-solid-hover">
              <MessageCircle size={16} />تواصل معنا للتفعيل
            </a>
          )}
          {isAdmin && (
            <Link href="/billing" prefetch={false} className="rounded-xl border border-line px-5 py-2.5 text-sm text-ink hover:bg-canvas">الاشتراك والباقة</Link>
          )}
        </div>
      </div>
    </div>
  )
}
