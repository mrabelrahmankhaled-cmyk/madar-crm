'use client'

import { HardDrive, Users, FileText, DatabaseZap, Server, Info } from 'lucide-react'

interface StorageClientProps {
  leadsCount: number
  usersCount: number
  logsCount: number
}

// Limits as defined in requirements
const LIMITS = {
  LEADS: 500000,
  USERS: 50000,
  LOGS: 2000000,
}

export default function StorageClient({ leadsCount, usersCount, logsCount }: StorageClientProps) {
  
  // Calculate percentages (capped at 100%)
  const leadsPct = Math.min((leadsCount / LIMITS.LEADS) * 100, 100)
  const usersPct = Math.min((usersCount / LIMITS.USERS) * 100, 100)
  const logsPct = Math.min((logsCount / LIMITS.LOGS) * 100, 100)

  // Color logic for bars (Green -> Orange -> Red)
  const getBarColor = (pct: number) => {
    if (pct >= 90) return 'bg-red-500 shadow-red-500/50'
    if (pct >= 75) return 'bg-amber-400 shadow-amber-400/50'
    return 'bg-primary shadow-primary/50' // Use brand gold as default "safe" color
  }

  const getTextColor = (pct: number) => {
    if (pct >= 90) return 'text-red-700'
    if (pct >= 75) return 'text-amber-700'
    return 'text-primary-ink'
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
            <DatabaseZap size={24} className="text-primary-ink" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink">التخزين والاستهلاك</h1>
            <p className="text-sm text-muted">
              مراقبة حدود وسعة النظام الحالي بشكل حي ومباشر.
            </p>
          </div>
        </div>
      </header>

      {/* ── Info Card ─────────────────────────────────────────────────────── */}
      <div className="mb-8 flex gap-4 rounded-2xl border border-line bg-surface p-6 shadow-lg">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-zinc-100">
          <Server size={24} className="text-primary-ink" />
        </div>
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
            خوادم سحابية آمنة
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-zinc-700">
            يتم استضافة قاعدة البيانات سحابياً بشكل آمن ومشفر. يتم حساب الاستهلاك والباقات في النظام بناءً على <strong className="text-primary-ink">عدد السجلات (Rows)</strong> المدخلة وليس الحجم الجغرافي للملفات.
          </p>
        </div>
      </div>

      {/* ── Metrics Grid ──────────────────────────────────────────────────── */}
      <div className="grid gap-6">
        
        {/* Leads Metric */}
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl transition-all hover:bg-surface">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-primary-ink">
                <Users size={18} />
              </div>
              <h3 className="text-base font-bold text-ink">العملاء المحتملون (Leads)</h3>
            </div>
            <div className={`text-xl font-bold font-mono flex items-center gap-2 ${getTextColor(leadsPct)}`} dir="ltr">
              <span>{leadsCount.toLocaleString('en-US')}</span>
              <span className="text-sm font-normal text-zinc-500">/ {LIMITS.LEADS.toLocaleString('en-US')}</span>
            </div>
          </div>
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-canvas shadow-inner">
            <div
              className={`absolute left-0 top-0 h-full rounded-full shadow-lg transition-all duration-1000 ease-out ${getBarColor(leadsPct)}`}
              style={{ width: `${leadsPct}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            تم استهلاك {leadsPct.toFixed(1)}% من سعة العملاء المتاحة
          </div>
        </div>

        {/* Users Metric */}
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl transition-all hover:bg-surface">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-primary-ink">
                <HardDrive size={18} />
              </div>
              <h3 className="text-base font-bold text-ink">المستخدمون (Users)</h3>
            </div>
            <div className={`text-xl font-bold font-mono flex items-center gap-2 ${getTextColor(usersPct)}`} dir="ltr">
              <span>{usersCount.toLocaleString('en-US')}</span>
              <span className="text-sm font-normal text-zinc-500">/ {LIMITS.USERS.toLocaleString('en-US')}</span>
            </div>
          </div>
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-canvas shadow-inner">
            <div
              className={`absolute left-0 top-0 h-full rounded-full shadow-lg transition-all duration-1000 ease-out ${getBarColor(usersPct)}`}
              style={{ width: `${usersPct}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-zinc-500">
            تم استهلاك {usersPct.toFixed(1)}% من حصة حسابات الموظفين
          </div>
        </div>

        {/* Logs Metric */}
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl transition-all hover:bg-surface">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-primary-ink">
                <FileText size={18} />
              </div>
              <h3 className="text-base font-bold text-ink">سجل التدقيق (Audit Logs)</h3>
            </div>
            <div className={`text-xl font-bold font-mono flex items-center gap-2 ${getTextColor(logsPct)}`} dir="ltr">
              <span>{logsCount.toLocaleString('en-US')}</span>
              <span className="text-sm font-normal text-zinc-500">/ {LIMITS.LOGS.toLocaleString('en-US')}</span>
            </div>
          </div>
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-canvas shadow-inner">
            <div
              className={`absolute left-0 top-0 h-full rounded-full shadow-lg transition-all duration-1000 ease-out ${getBarColor(logsPct)}`}
              style={{ width: `${logsPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
            <span>تم استهلاك {logsPct.toFixed(1)}% من سعة السجلات</span>
            {logsPct > 80 && (
              <span className="flex items-center gap-1 text-amber-700">
                <Info size={12} /> السجلات القديمة ستحذف تلقائياً عند تجاوز الحد
              </span>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}
