'use client'

import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export const inputCls =
  'w-full rounded-xl border border-line bg-zinc-100 px-3 py-2 text-sm text-ink ' +
  'outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60'
export const btnDanger =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-500 disabled:opacity-60'
export const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm text-zinc-700 transition hover:text-ink disabled:opacity-60'

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <>
      <div className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm" onClick={onClose} />
      <div
        className={`fixed left-1/2 top-1/2 z-50 w-full ${wide ? 'max-w-2xl' : 'max-w-md'} -translate-x-1/2 -translate-y-1/2 p-4`}
        dir="rtl"
        role="dialog"
        aria-label={title}
      >
        <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h3 className="text-base font-bold text-ink">{title}</h3>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-zinc-50 hover:text-ink" aria-label="إغلاق">
              <X size={18} />
            </button>
          </div>
          <div className="overflow-y-auto p-5">{children}</div>
        </div>
      </div>
    </>
  )
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-700">{message}</p>
}

const STATUS_STYLE: Record<string, string> = {
  trial: 'bg-sky-500/15 text-sky-700',
  active: 'bg-emerald-500/15 text-emerald-700',
  past_due: 'bg-amber-500/15 text-amber-700',
  suspended: 'bg-red-500/15 text-red-700',
  cancelled: 'bg-zinc-500/20 text-zinc-700',
}
const STATUS_LABEL: Record<string, string> = {
  trial: 'تجربة',
  active: 'نشط',
  past_due: 'متأخر السداد',
  suspended: 'موقوف',
  cancelled: 'ملغي',
}
export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[status] ?? ''}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}
