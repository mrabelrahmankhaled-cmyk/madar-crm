'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, RefreshCw } from 'lucide-react'
import { generateDailyReportNow } from '@/app/actions/manager'

export default function GenerateReportButton() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={pending}
              onClick={() => { setError(null); start(async () => {
                const r = await generateDailyReportNow()
                if (r.success) router.push(`/reports/daily?id=${r.id}`)
                else setError(r.error)
              }) }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60">
        {pending ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
        {pending ? 'جارٍ إنشاء التقرير…' : 'إنشاء تقرير اليوم الآن'}
      </button>
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
    </div>
  )
}
