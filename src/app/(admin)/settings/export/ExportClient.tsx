'use client'

import { useState } from 'react'
import { Download, Loader2, FileSpreadsheet, ShieldCheck } from 'lucide-react'

export default function ExportClient() {
  const [isExporting, setIsExporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleExport = async () => {
    setIsExporting(true)
    setErrorMsg('')
    try {
      const response = await fetch('/api/export', {
        method: 'GET',
      })
      
      if (!response.ok) {
        const text = await response.text()
        throw new Error(text || 'حدث خطأ أثناء التصدير')
      }

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'leads_export.csv'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    } catch (err: any) {
      setErrorMsg(err.message)
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
          <Download size={24} className="text-primary-ink" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-ink">تصدير البيانات</h1>
          <p className="text-sm text-muted">تنزيل بيانات العملاء المحتملين بصيغة جدولية آمنة.</p>
        </div>
      </header>

      {/* ── Export Card ───────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        <div className="p-8">
          <div className="flex flex-col items-center justify-center text-center">
            <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-primary-soft ring-4 ring-primary/20">
              <FileSpreadsheet size={48} className="text-primary-ink" strokeWidth={1} />
            </div>
            
            <h2 className="mb-4 text-xl font-bold text-ink">تصدير العملاء المحتملين</h2>
            
            <p className="mb-6 max-w-lg text-sm text-zinc-700">
              سيتم تصدير البيانات إلى ملف <strong className="text-ink">CSV</strong> مدعوم باللغة العربية (UTF-8).
              يمكنك فتح هذا الملف باستخدام Microsoft Excel أو Google Sheets.
            </p>

            <div className="mb-8 flex max-w-md items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-start text-sm text-emerald-700">
              <ShieldCheck size={24} className="shrink-0" />
              <p>
                <strong>فلترة أمنية تلقائية:</strong> الملف المُصدّر سيتضمن فقط بيانات العملاء التي يُسمح لك بالوصول إليها ورؤيتها وفقاً لصلاحيتك في النظام.
              </p>
            </div>

            {errorMsg && (
              <div className="mb-6 rounded-lg bg-red-500/10 p-4 text-sm font-semibold text-red-600">
                {errorMsg}
              </div>
            )}

            <button
              onClick={handleExport}
              disabled={isExporting}
              className="inline-flex w-full max-w-xs items-center justify-center gap-2 rounded-xl bg-primary-solid px-6 py-3.5 font-bold text-white shadow-lg shadow-primary/20 transition-all hover:bg-primary-solid-hover hover:shadow-primary/40 disabled:opacity-70"
            >
              {isExporting ? (
                <>
                  <Loader2 size={20} className="animate-spin" />
                  جاري تجهيز الملف...
                </>
              ) : (
                <>
                  <Download size={20} />
                  تصدير بصيغة CSV
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
