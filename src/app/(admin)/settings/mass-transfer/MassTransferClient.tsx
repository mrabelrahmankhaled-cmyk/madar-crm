'use client'

import { useState } from 'react'
import { transferAllLeadsFromTo } from '@/app/actions/leads'
import { ArrowRightLeft, AlertTriangle, CheckCircle2 } from 'lucide-react'

interface Profile {
  id: string
  full_name: string
  is_active: boolean
}

export default function MassTransferClient({
  profiles,
  leadsCountByOwner,
  userRole,
  currentUserId,
}: {
  profiles: Profile[]
  leadsCountByOwner: Record<string, number>
  userRole?: string
  currentUserId?: string
}) {
  const [fromOwner, setFromOwner] = useState(userRole === 'DATA_MANAGER' ? currentUserId || '' : '')
  const [toOwner, setToOwner] = useState('')
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const fromCount = leadsCountByOwner[fromOwner] || 0

  const handleTransfer = async () => {
    if (!fromOwner || !toOwner) {
      setError('يرجى تحديد كلا الموظفين (من وإلى).')
      return
    }
    if (fromOwner === toOwner) {
      setError('لا يمكن النقل لنفس الموظف.')
      return
    }
    if (fromCount === 0) {
      setError('الموظف المحدد لا يملك أي عملاء لنقلهم.')
      return
    }

    const fromProfile = profiles.find((p) => p.id === fromOwner)
    const toProfile = profiles.find((p) => p.id === toOwner)

    if (!confirm(`هل أنت متأكد من نقل ${fromCount} عميل من ${fromProfile?.full_name} إلى ${toProfile?.full_name}؟`)) {
      return
    }

    setIsPending(true)
    setError(null)
    setSuccess(null)

    const result = await transferAllLeadsFromTo(fromOwner, toOwner)
    if (result.success) {
      setSuccess(`تم النقل بنجاح: تم نقل ${result.data.transferred} عميل.`)
      // Optimistic update of counts
      leadsCountByOwner[toOwner] = (leadsCountByOwner[toOwner] || 0) + fromCount
      leadsCountByOwner[fromOwner] = 0
      setFromOwner('')
      setToOwner('')
    } else {
      setError(result.error)
    }

    setIsPending(false)
  }

  return (
    <div className="rounded-xl border border-line bg-surface p-6">
      {error && (
        <div className="mb-6 rounded-lg bg-red-500/10 p-4 text-sm text-red-700 flex items-center gap-2 border border-red-500/20">
          <AlertTriangle size={18} />
          {error}
        </div>
      )}
      {success && (
        <div className="mb-6 rounded-lg bg-emerald-500/10 p-4 text-sm text-emerald-700 flex items-center gap-2 border border-emerald-500/20">
          <CheckCircle2 size={18} />
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-6 items-end">
        {/* From */}
        <div>
          <label className="mb-2 block text-sm font-medium text-zinc-700">
            نقل من الموظف:
          </label>
          <select
            value={fromOwner}
            onChange={(e) => {
              setFromOwner(e.target.value)
              setError(null)
              setSuccess(null)
            }}
            className="w-full rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-ink focus:border-primary focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
            disabled={isPending || userRole === 'DATA_MANAGER'}
          >
            <option value="">— اختر الموظف —</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || 'بدون اسم'} {!p.is_active && '(موقوف)'} — ({leadsCountByOwner[p.id] || 0} عملاء)
              </option>
            ))}
          </select>
          {fromOwner && (
            <p className="mt-2 text-xs text-primary-ink">
              سيتم نقل {fromCount} عميل.
            </p>
          )}
        </div>

        {/* Icon */}
        <div className="hidden md:flex h-[46px] w-[46px] items-center justify-center rounded-full bg-canvas border border-line text-zinc-500 mb-0.5">
          <ArrowRightLeft size={20} className="rotate-0 rtl:rotate-180" />
        </div>

        {/* To */}
        <div>
          <label className="mb-2 block text-sm font-medium text-zinc-700">
            نقل إلى الموظف:
          </label>
          <select
            value={toOwner}
            onChange={(e) => {
              setToOwner(e.target.value)
              setError(null)
              setSuccess(null)
            }}
            className="w-full rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-ink focus:border-primary focus:outline-none"
            disabled={isPending}
          >
            <option value="">— اختر الموظف —</option>
            {profiles
              .filter(p => p.is_active && p.id !== fromOwner) // Only active users can receive leads
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name || 'بدون اسم'} — ({leadsCountByOwner[p.id] || 0} عملاء حالياً)
                </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-8 border-t border-line pt-6 flex justify-end">
        <button
          onClick={handleTransfer}
          disabled={isPending || !fromOwner || !toOwner || fromCount === 0}
          className="flex items-center gap-2 rounded-xl bg-primary-solid px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-solid-hover disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isPending ? 'جاري النقل...' : 'تأكيد ونقل الملكية'}
        </button>
      </div>
    </div>
  )
}
