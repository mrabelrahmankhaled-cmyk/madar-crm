'use client'

import { useState, useTransition, useMemo } from 'react'
import { Trash2, RefreshCw, AlertTriangle, User, Calendar, Search } from 'lucide-react'
import { format } from 'date-fns'
import { ar } from 'date-fns/locale'
import { restoreLead, permanentDeleteLead, massRestoreLeads, massPermanentDeleteLeads } from '@/app/actions/leads'
import { useRouter } from 'next/navigation'

interface DeletedLead {
  id: string
  lead_name: string
  unified_phone: string
  deleted_at: string
  owner_id: string
  profiles?: { full_name: string } | null
}

interface RecycleBinClientProps {
  initialLeads: DeletedLead[]
}

export default function RecycleBinClient({ initialLeads }: RecycleBinClientProps) {
  const router = useRouter()
  // Local state for UI responsiveness (but rely on server props primarily)
  const [leads, setLeads] = useState<DeletedLead[]>(initialLeads)
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [isPending, startTransition] = useTransition()
  
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  // Filtered leads based on search
  const filteredLeads = useMemo(() => {
    let result = initialLeads
    if (search) {
      const lower = search.toLowerCase()
      result = result.filter(
        (l) =>
          l.lead_name.toLowerCase().includes(lower) ||
          l.unified_phone.toLowerCase().includes(lower) ||
          (l.profiles?.full_name || '').toLowerCase().includes(lower)
      )
    }
    return result
  }, [initialLeads, search])

  // Bulk Selection
  const allSelected = filteredLeads.length > 0 && selectedIds.size === filteredLeads.length
  
  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filteredLeads.map(l => l.id)))
    }
  }

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedIds(next)
  }

  const clearSelection = () => setSelectedIds(new Set())

  // Single Actions
  const handleRestore = (id: string) => {
    startTransition(async () => {
      const res = await restoreLead(id)
      if (res.success) {
        alert('تم استعادة العميل بنجاح')
        router.refresh()
      } else {
        alert(res.error || 'حدث خطأ')
      }
    })
  }

  const handlePermanentDelete = (id: string) => {
    startTransition(async () => {
      const res = await permanentDeleteLead(id)
      if (res.success) {
        alert('تم الحذف النهائي بنجاح')
        setConfirmDeleteId(null)
        router.refresh()
      } else {
        alert(res.error || 'حدث خطأ')
      }
    })
  }

  // Bulk Actions
  const handleBulkRestore = () => {
    if (!confirm('هل أنت متأكد من استعادة العملاء المحددين؟')) return;
    
    const ids = Array.from(selectedIds)
    startTransition(async () => {
      const result = await massRestoreLeads(ids)
      if (result.success) {
        alert(`تم استعادة ${result.data?.restored} عميل بنجاح`)
        clearSelection()
        router.refresh()
      } else {
        alert(result.error || 'حدث خطأ')
      }
    })
  }

  const handleBulkPermanentDelete = () => {
    if (!confirm('تحذير: سيتم حذف العملاء المحددين نهائياً ولا يمكن التراجع. هل أنت متأكد؟')) return;
    
    const ids = Array.from(selectedIds)
    startTransition(async () => {
      const result = await massPermanentDeleteLeads(ids)
      if (result.success) {
        alert(`تم حذف ${result.data?.deleted} عميل نهائياً بنجاح`)
        clearSelection()
        router.refresh()
      } else {
        alert(result.error || 'حدث خطأ')
      }
    })
  }

  return (
    <div className="mx-auto max-w-6xl p-6 pb-32 relative">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
            <Trash2 size={24} className="text-primary-ink" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink">سلة المحذوفات</h1>
            <p className="text-sm text-muted">
              إدارة العملاء المحذوفين. يتم إخفاء هؤلاء العملاء من باقي أجزاء النظام.
            </p>
          </div>
        </div>
      </header>

      {/* ── Toolbar ───────────────────────────────────────────────────────── */}
      <div className="mb-4 flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Search */}
        <div className="relative w-full max-w-md">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
          <input
            type="text"
            placeholder="بحث بالاسم أو رقم الهاتف..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-xl border border-line bg-surface pr-10 pl-4 text-sm text-ink placeholder-zinc-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
          />
        </div>
      </div>

      {/* ── Data Table ────────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        {filteredLeads.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-zinc-100">
              <Trash2 size={32} className="text-zinc-500" strokeWidth={1} />
            </div>
            <h3 className="mb-2 text-lg font-bold text-ink">لا توجد نتائج</h3>
            <p className="text-sm text-muted">سلة المحذوفات فارغة أو لا يوجد تطابق مع بحثك.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm text-zinc-700">
              <thead className="border-b border-line bg-canvas/50">
                <tr>
                  <th className="px-6 py-4 w-12 text-center">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-line bg-canvas text-primary-ink focus:ring-primary/20"
                    />
                  </th>
                  <th className="px-6 py-4 font-bold text-primary-ink">العميل</th>
                  <th className="px-6 py-4 font-bold text-primary-ink">المالك الأصلي</th>
                  <th className="px-6 py-4 font-bold text-primary-ink">تاريخ الحذف</th>
                  <th className="px-6 py-4 font-bold text-primary-ink text-end">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredLeads.map((lead) => (
                  <tr key={lead.id} className={`transition-colors hover:bg-zinc-50 ${selectedIds.has(lead.id) ? 'bg-primary-soft/60' : ''}`}>
                    <td className="px-6 py-4 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(lead.id)}
                        onChange={() => toggleSelect(lead.id)}
                        className="h-4 w-4 rounded border-line bg-canvas text-primary-ink focus:ring-primary/20"
                      />
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-ink">{lead.lead_name}</div>
                      <div className="text-xs text-zinc-500" dir="ltr">{lead.unified_phone}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <User size={14} className="text-muted" />
                        <span>{lead.profiles?.full_name || 'غير معروف'}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 text-xs">
                        <Calendar size={14} className="text-muted" />
                        <span>
                          {format(new Date(lead.deleted_at), 'dd MMM yyyy, hh:mm a', { locale: ar })}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-end">
                      {confirmDeleteId === lead.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            disabled={isPending}
                            onClick={() => handlePermanentDelete(lead.id)}
                            className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-50"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            disabled={isPending}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg bg-zinc-400 px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-zinc-400 disabled:opacity-50"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            disabled={isPending}
                            onClick={() => handleRestore(lead.id)}
                            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            <RefreshCw size={14} /> استعادة
                          </button>
                          <button
                            disabled={isPending}
                            onClick={() => setConfirmDeleteId(lead.id)}
                            className="flex items-center gap-1.5 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <AlertTriangle size={14} /> حذف نهائي
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Floating Action Bar for Bulk Selection ────────────────────────── */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 shadow-[0_0_40px_rgba(0,0,0,0.5)] bg-surface border border-primary-border rounded-2xl p-4 flex items-center gap-6 z-50 animate-in slide-in-from-bottom-10">
          <div className="flex items-center gap-3 pr-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary-ink font-bold">
              {selectedIds.size}
            </div>
            <span className="text-ink font-medium">عميل محدد</span>
          </div>

          <div className="flex items-center gap-2 border-r border-line pr-6">
            <button
              onClick={handleBulkRestore}
              disabled={isPending}
              className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-2.5 text-sm font-bold text-emerald-700 hover:bg-emerald-500/20 transition disabled:opacity-50 border border-emerald-500/20"
            >
              <RefreshCw size={16} />
              استعادة الكل
            </button>
            <button
              onClick={handleBulkPermanentDelete}
              disabled={isPending}
              className="flex items-center gap-2 rounded-xl bg-red-500/10 px-4 py-2.5 text-sm font-bold text-red-700 hover:bg-red-500/20 transition disabled:opacity-50 border border-red-500/20"
            >
              <Trash2 size={16} />
              حذف نهائي للكل
            </button>
            <button
              onClick={clearSelection}
              disabled={isPending}
              className="mr-2 text-sm text-muted hover:text-ink transition underline"
            >
              إلغاء التحديد
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
