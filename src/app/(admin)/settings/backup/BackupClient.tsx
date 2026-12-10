'use client'

import { useState } from 'react'
import { Database, AlertTriangle, Download, HardDrive, CheckCircle2 } from 'lucide-react'

export default function BackupClient() {
  const [isDownloading, setIsDownloading] = useState(false)
  const [success, setSuccess] = useState(false)

  const handleDownload = async () => {
    setIsDownloading(true)
    setSuccess(false)

    try {
      const res = await fetch('/api/backup')
      
      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || 'Failed to download backup')
      }

      // Read response as blob
      const blob = await res.blob()
      
      // Get filename from Content-Disposition header if available
      const disposition = res.headers.get('Content-Disposition')
      let filename = 'crm_backup.json'
      if (disposition && disposition.includes('filename=')) {
        const matches = disposition.match(/filename="(.+)"/)
        if (matches && matches[1]) {
          filename = matches[1]
        }
      }

      // Create a temporary link to download the blob
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)

      setSuccess(true)
      
      // Reset success message after 5 seconds
      setTimeout(() => {
        setSuccess(false)
      }, 5000)
    } catch (error: any) {
      alert(`خطأ أثناء إنشاء النسخة الاحتياطية: ${error.message}`)
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
            <Database size={24} className="text-primary-ink" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink">النسخ الاحتياطي (Backup)</h1>
            <p className="text-sm text-muted">
              استخراج نسخة كاملة من بيانات النظام للإدارة والمراجعة.
            </p>
          </div>
        </div>
      </header>

      {/* ── Main Content ──────────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-line bg-surface p-8 shadow-xl">
        <div className="mb-8 flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-zinc-100">
            <HardDrive size={24} className="text-primary-ink" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">تصدير قاعدة البيانات بالكامل</h2>
            <p className="mt-1 text-sm leading-relaxed text-zinc-700">
              سيقوم هذا الإجراء بإنشاء ملف بصيغة <code>JSON</code> يحتوي على نسخة طبق الأصل من قاعدة البيانات الخاصة بالنظام بالكامل في اللحظة الحالية.
            </p>
            <ul className="mt-4 list-inside list-disc space-y-1 text-sm text-muted">
              <li>جدول المستخدمين (الموظفين وصلاحياتهم).</li>
              <li>جدول العملاء (جميع العملاء، بما في ذلك المحذوفين مؤقتاً).</li>
              <li>سجل النظام (Audit Logs) وتفاصيل العمليات.</li>
            </ul>
          </div>
        </div>

        {/* ── Warning Box ─────────────────────────────────────────────────── */}
        <div className="mb-8 flex gap-3 rounded-xl border border-primary-border bg-primary-soft p-5">
          <AlertTriangle size={20} className="shrink-0 text-primary-ink" />
          <div>
            <h3 className="text-sm font-bold text-primary-ink">تنبيه أمني هام</h3>
            <p className="mt-1 text-xs leading-relaxed text-primary-ink/80">
              الملف المستخرج يحتوي على كافة أسرار العمل وبيانات العملاء الحساسة بدون تشفير. يرجى تخزين هذا الملف في مكان آمن وغير متصل بالإنترنت (Offline) فور تحميله، وعدم مشاركته عبر البريد الإلكتروني أو تطبيقات المراسلة.
            </p>
          </div>
        </div>

        {/* ── Action Area ─────────────────────────────────────────────────── */}
        <div className="flex flex-col items-center justify-center rounded-xl bg-canvas/50 p-8 border border-line">
          {success ? (
            <div className="flex flex-col items-center justify-center text-center">
              <CheckCircle2 size={48} className="mb-4 text-emerald-700" />
              <h3 className="text-lg font-bold text-emerald-700">تم التصدير بنجاح</h3>
              <p className="text-sm text-muted">تم تحميل ملف النسخة الاحتياطية إلى جهازك.</p>
            </div>
          ) : (
            <button
              onClick={handleDownload}
              disabled={isDownloading}
              className="group relative flex w-full max-w-sm items-center justify-center gap-2 overflow-hidden rounded-xl bg-primary-solid px-8 py-4 font-bold text-white shadow-sm transition-all hover:bg-primary-solid-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDownloading ? (
                <>
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-transparent" />
                  جاري جيل النسخة...
                </>
              ) : (
                <>
                  <Download size={20} className="transition-transform group-hover:-translate-y-1" />
                  إنشاء وتحميل نسخة احتياطية
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
