'use client'

import Link from 'next/link'
import { Users, X } from 'lucide-react'

/** Shown instead of the "add user" form when the workspace is at its seat limit. */
export default function SeatLimitDialog({
  isOpen,
  onClose,
  used,
  limit,
  canUpgrade,
}: {
  isOpen: boolean
  onClose: () => void
  used: number
  limit: number
  canUpgrade: boolean
}) {
  if (!isOpen) return null
  return (
    <>
      <div className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 p-4" dir="rtl" role="alertdialog">
        <div className="rounded-2xl border border-amber-500/30 bg-canvas p-6 shadow-2xl">
          <div className="mb-4 flex items-start justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15">
              <Users size={22} className="text-amber-700" />
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-zinc-50 hover:text-ink">
              <X size={18} />
            </button>
          </div>
          <h3 className="mb-2 text-lg font-bold text-ink">بلغت الحد الأقصى للمستخدمين</h3>
          <p className="mb-1 text-sm text-zinc-700">
            تسمح باقتك الحالية بـ {limit} مستخدم، ولديك حالياً {used} مستخدم نشط.
          </p>
          <p className="mb-6 text-sm text-muted">
            {canUpgrade
              ? 'رقِّ الباقة لإضافة مزيد من الموظفين، أو أوقف حساب موظف لا يستخدم النظام لتوفير مقعد.'
              : 'تواصل مع مدير الشركة لترقية الباقة، أو أوقف حساب موظف لا يستخدم النظام.'}
          </p>
          <div className="flex gap-3">
            {canUpgrade && (
              <Link prefetch={false}
                href="/billing"
                className="flex-1 rounded-xl bg-primary-solid py-2.5 text-center text-sm font-bold text-white transition hover:bg-primary-solid-hover"
              >
                ترقية الباقة
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-line py-2.5 text-sm text-zinc-700 hover:text-ink"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
