import Link from 'next/link'

export default function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="روابط قانونية" className={`flex justify-center gap-3 text-[11px] text-zinc-500 ${className}`} dir="rtl">
      <Link href="/privacy" className="hover:text-ink">سياسة الخصوصية</Link>
      <span aria-hidden>·</span>
      <Link href="/terms" className="hover:text-ink">شروط الاستخدام</Link>
      <span aria-hidden>·</span>
      <Link href="/data-deletion" className="hover:text-ink">حذف البيانات</Link>
    </nav>
  )
}
