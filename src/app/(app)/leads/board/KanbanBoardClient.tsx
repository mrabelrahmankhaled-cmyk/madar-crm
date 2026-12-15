'use client'

import { useState, useTransition, useEffect } from 'react'
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd'
import Link from 'next/link'
import { LayoutList, MessageCircle, User, Phone } from 'lucide-react'
import { updateLeadStatus } from '@/app/actions/leads'
import type { LeadWithOwner } from './page'
import { logWhatsAppInteraction } from '@/app/actions/engagement'
import { formatPhoneDisplay } from '@/lib/utils/phone'

const STATUS_COLORS: Record<string, string> = {
  'جديد': 'border-blue-500/30 bg-blue-500/10 text-blue-700',
  'قيد التنفيذ': 'border-amber-500/30 bg-amber-500/10 text-amber-700',
  'متابعة': 'border-violet-500/30 bg-violet-500/10 text-violet-700',
  'مهتم': 'border-teal-500/30 bg-teal-500/10 text-teal-700',
  'تم الإغلاق بنجاح': 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700',
  'تم الإغلاق بخسارة': 'border-red-500/30 bg-red-500/10 text-red-700',
  'غير مهتم': 'border-zinc-500/30 bg-zinc-500/10 text-muted',
  'مرفوض': 'border-red-500/30 bg-red-500/10 text-red-700',
  'غير محدد': 'border-zinc-400/30 bg-zinc-400/10 text-zinc-700',
}
const DEFAULT_COLOR = 'border-zinc-500/30 bg-zinc-500/10 text-muted'

export default function KanbanBoardClient({
  initialLeads,
  totalLeads = 0,
  statusOptions,
}: {
  initialLeads: LeadWithOwner[]
  totalLeads?: number
  statusOptions: string[]
}) {
  const [leads, setLeads] = useState<LeadWithOwner[]>(initialLeads)
  const [isPending, startTransition] = useTransition()
  const [isMounted, setIsMounted] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  // Progressive background fetch for remaining leads
  useEffect(() => {
    if (initialLeads.length >= totalLeads || totalLeads === 0) return;

    let isMountedLocal = true;
    setIsSyncing(true);

    async function fetchRemaining() {
      const { createClient } = await import('@/lib/supabase/client');
      const supabase = createClient();
      const PAGE_SIZE = 1000;
      let offset = initialLeads.length;

      while (offset < totalLeads && isMountedLocal) {
        const { data } = await supabase
          .from('leads')
          .select(`
            id, lead_name, unified_phone, lead_status, lead_source,
            last_contact_date, custom_data, owner_id, created_at, updated_at,
            owner:profiles!owner_id ( full_name )
          `)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1);

        if (data && data.length > 0) {
          if (isMountedLocal) {
            setLeads(prev => {
              const existingIds = new Set(prev.map(l => l.id))
              const newLeads = (data as any[]).filter(d => !existingIds.has(d.id))
              return [...prev, ...(newLeads as LeadWithOwner[])]
            });
          }
          offset += data.length;
        } else {
          break;
        }

        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      if (isMountedLocal) setIsSyncing(false);
    }

    fetchRemaining();

    return () => {
      isMountedLocal = false;
    }
  }, [initialLeads, totalLeads]);

  // Columns data: dynamic statuses + "غير محدد"
  const columns = [
    ...statusOptions.map((status) => ({
      status,
      items: leads.filter((l) => l.lead_status === status),
    })),
    {
      status: 'غير محدد',
      items: leads.filter((l) => !l.lead_status || !statusOptions.includes(l.lead_status)),
    },
  ]

  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result
    if (!destination) return
    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) return

    const targetStatus = destination.droppableId
    const sourceStatus = source.droppableId

    const movedLead = leads.find((l) => l.id === draggableId)
    if (!movedLead) return

    const previousStatus = movedLead.lead_status

    // Optimistic UI update
    setLeads((prev) =>
      prev.map((l) =>
        l.id === draggableId ? { ...l, lead_status: targetStatus === 'غير محدد' ? null : targetStatus } : l
      )
    )

    // Background update
    startTransition(async () => {
      const dbStatus = targetStatus === 'غير محدد' ? null : targetStatus
      const res = await updateLeadStatus(draggableId, dbStatus)
      if (!res.success) {
        alert('فشل تحديث الحالة: ' + res.error)
        // Revert
        setLeads((prev) =>
          prev.map((l) =>
            l.id === draggableId ? { ...l, lead_status: previousStatus } : l
          )
        )
      }
    })
  }

  const handleWhatsApp = (leadId: string, leadName: string, phone: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!phone) return
    const clean = phone.replace(/\D/g, '')
    window.open(`https://wa.me/${clean}`, '_blank')
    logWhatsAppInteraction(leadId, leadName)
  }

  if (!isMounted) return null // avoid hydration mismatch

  return (
    <div className="flex h-screen flex-col bg-canvas" dir="rtl">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-line bg-surface px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">مسار المبيعات</h1>
          <p className="text-xs text-zinc-500">إدارة تفاعلية لحالات العملاء عبر السحب والإفلات</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-xl bg-canvas p-1 ring-1 ring-line">
            <Link prefetch={false} href="/leads" className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-muted transition hover:text-ink">
              <LayoutList size={14} /> عرض الجدول
            </Link>
            <button className="flex items-center gap-2 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-bold text-ink shadow">
              عرض اللوحة
            </button>
          </div>
        </div>
      </header>

      {/* Board */}
      <main className="flex-1 overflow-x-auto p-6 scrollbar-hide">
        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="flex h-full items-start gap-6">
            {columns.map((col) => {
              const colorClass = STATUS_COLORS[col.status] || DEFAULT_COLOR
              return (
                <div key={col.status} className="flex h-full w-[320px] shrink-0 flex-col rounded-2xl bg-surface/40 ring-1 ring-line">
                  {/* Column Header */}
                  <div className={`m-3 flex items-center justify-between rounded-xl border px-4 py-2.5 shadow-sm ${colorClass}`}>
                    <h3 className="font-bold text-sm">{col.status}</h3>
                    <span className="flex h-5 items-center justify-center rounded-full bg-canvas/40 px-2 text-[11px] font-bold shadow-inner">
                      {col.items.length}
                    </span>
                  </div>

                  {/* Droppable Area */}
                  <Droppable droppableId={col.status}>
                    {(provided, snapshot) => (
                      <div
                        {...provided.droppableProps}
                        ref={provided.innerRef}
                        className={`flex-1 overflow-y-auto px-3 pb-3 transition-colors ${
                          snapshot.isDraggingOver ? 'bg-zinc-50' : ''
                        }`}
                      >
                        <div className="space-y-3 min-h-[100px]">
                          {col.items.map((lead, index) => (
                            <Draggable key={lead.id} draggableId={lead.id} index={index}>
                              {(provided, snapshot) => (
                                <div
                                  ref={provided.innerRef}
                                  {...provided.draggableProps}
                                  {...provided.dragHandleProps}
                                  className={`group relative rounded-xl border bg-zinc-100 p-4 shadow-md transition-all ${
                                    snapshot.isDragging ? 'rotate-2 scale-105 border-primary shadow-primary/20 z-50' : 'border-line hover:border-zinc-300'
                                  }`}
                                >
                                  <Link prefetch={false} href={`/leads/${lead.id}`} className="absolute inset-0 z-0" />
                                  
                                  <div className="relative z-10 flex items-start justify-between mb-2">
                                    <h4 className="font-bold text-sm text-ink">{lead.lead_name}</h4>
                                    <button
                                      onClick={(e) => handleWhatsApp(lead.id, lead.lead_name, lead.unified_phone, e)}
                                      className="rounded-lg bg-[#25D366]/10 p-1.5 text-[#128C7E] opacity-0 transition group-hover:opacity-100 hover:bg-[#25D366]/20"
                                      title="تواصل واتساب"
                                    >
                                      <MessageCircle size={14} />
                                    </button>
                                  </div>
                                  <div className="relative z-10 mb-3 flex items-center gap-1.5 text-xs font-mono text-muted" dir="ltr">
                                    <Phone size={10} /> {lead.unified_phone}
                                  </div>
                                  <div className="relative z-10 flex items-center gap-2 border-t border-line pt-3">
                                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas ring-1 ring-line">
                                      <User size={10} className="text-primary-ink" />
                                    </div>
                                    <span className="text-[10px] text-zinc-600 font-medium">
                                      {lead.owner?.full_name || 'غير محدد'}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                        </div>
                      </div>
                    )}
                  </Droppable>
                </div>
              )
            })}
          </div>
        </DragDropContext>
      </main>
    </div>
  )
}
