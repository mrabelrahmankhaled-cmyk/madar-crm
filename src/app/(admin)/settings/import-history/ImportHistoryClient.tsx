'use client'

import { useState, useTransition } from 'react'
import { Undo2, AlertTriangle, Loader2, Eye } from 'lucide-react'
import { rollbackImport } from '@/app/actions/import'
import Link from 'next/link'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

export interface ImportHistoryRow {
  id: string
  created_at: string
  details: any
  user: { full_name: string } | null
}

export default function ImportHistoryClient({ history }: { history: ImportHistoryRow[] }) {
  const [isPending, startTransition] = useTransition()
  const [rollingBackId, setRollingBackId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleRollback = (batchId: string) => {
    if (!confirm('تحذير: التراجع عن الاستيراد سيقوم بحذف جميع العملاء الذين تم استيرادهم في هذه الدفعة نهائياً. هل أنت متأكد؟')) {
      return
    }

    setRollingBackId(batchId)
    setErrorMsg(null)

    startTransition(async () => {
      const res = await rollbackImport(batchId)
      if (!res.success) {
        setErrorMsg(res.message)
      } else {
        alert('تم التراجع بنجاح.')
      }
      setRollingBackId(null)
    })
  }

  if (history.length === 0) {
    return (
      <div className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center">
        <p className="text-sm text-muted">لا يوجد سجل عمليات استيراد سابقة.</p>
      </div>
    )
  }

  return (
    <div className="mt-8">
      {errorMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={16} />
          {errorMsg}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-canvas/50">
              <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">التاريخ</th>
              <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">المستخدم</th>
              <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">العملاء المضافين</th>
              <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">المكررين (تم تخطيهم)</th>
              <th className="px-4 py-3 text-end text-[11px] font-bold uppercase tracking-widest text-primary-ink">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {history.map((row) => {
              const batchId = row.details?.batch_id
              const upserted = row.details?.upserted || 0
              const duplicates = row.details?.duplicates || 0
              const isRollingBack = rollingBackId === batchId

              return (
                <tr key={row.id} className="hover:bg-zinc-50 transition">
                  <td className="px-4 py-3 text-zinc-700">
                    {new Date(row.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-3 font-medium text-ink">
                    {row.user?.full_name || 'غير معروف'}
                  </td>
                  <td className="px-4 py-3 text-emerald-700 font-mono">
                    +{upserted}
                  </td>
                  <td className="px-4 py-3 text-amber-700 font-mono">
                    {duplicates}
                  </td>
                  <td className="px-4 py-3 text-end">
                    <div className="flex items-center justify-end gap-2">
                      {batchId && (
                        <Link prefetch={false}
                          href={`/settings/import-history/${batchId}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200 hover:text-ink"
                        >
                          <Eye size={14} />
                          التفاصيل
                        </Link>
                      )}
                      
                      {batchId && upserted > 0 && (
                        <button
                          onClick={() => handleRollback(batchId)}
                          disabled={isPending || isRollingBack || row.details?.rolled_back}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50"
                        >
                          {isRollingBack ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}
                          {row.details?.rolled_back ? 'تم التراجع' : 'تراجع'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
