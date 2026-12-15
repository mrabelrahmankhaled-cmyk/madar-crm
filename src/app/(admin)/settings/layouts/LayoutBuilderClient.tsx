'use client'

import { useState, useTransition, useMemo } from 'react'
import Link from 'next/link'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  DragOverEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Layers,
  Save,
  Plus,
  Type,
  Mail,
  Phone,
  ListOrdered,
  Calendar,
  Hash,
  Link as LinkIcon,
  ToggleRight,
  ChevronDown,
  GripVertical,
  ArrowUpDown,
  Pen,
  Trash2,
  Edit2
} from 'lucide-react'

import type { SystemField, CrmModule, CustomFieldType } from '@/types/database'
import FieldBuilderModal from '@/components/settings/FieldBuilderModal'
import { saveLayoutOrder } from '@/app/actions/fields'

// ─────────────────────────────────────────────────────────────────────────────
//  Palette Items
// ─────────────────────────────────────────────────────────────────────────────

const PALETTE_ITEMS: { type: CustomFieldType; label: string; icon: React.ReactNode }[] = [
  { type: 'SINGLE_LINE', label: 'سطر واحد', icon: <Type size={16} /> },
  { type: 'MULTI_LINE', label: 'وضع سطور متعددة', icon: <Type size={16} /> },
  { type: 'EMAIL', label: 'البريد الإلكتروني', icon: <Mail size={16} /> },
  { type: 'PHONE', label: 'هاتف', icon: <Phone size={16} /> },
  { type: 'PICKLIST', label: 'قائمة الاختيار', icon: <ChevronDown size={16} /> },
  { type: 'MULTI_SELECT', label: 'تحديد متعدد', icon: <ListOrdered size={16} /> },
  { type: 'DATE', label: 'التاريخ', icon: <Calendar size={16} /> },
  { type: 'NUMBER', label: 'الرقم', icon: <Hash size={16} /> },
  { type: 'URL', label: 'عنوان URL', icon: <LinkIcon size={16} /> },
  { type: 'CHECKBOX', label: 'خانة اختيار', icon: <ToggleRight size={16} /> },
]

// ─────────────────────────────────────────────────────────────────────────────
//  Sortable Field Item
// ─────────────────────────────────────────────────────────────────────────────

function SortableField({ field, onEdit }: { field: SystemField, onEdit?: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex items-center gap-3 rounded-lg border border-line bg-surface p-3 shadow-sm transition hover:border-primary-border ${
        isDragging ? 'ring-2 ring-primary z-10 relative' : ''
      }`}
    >
      <div {...attributes} {...listeners} className="cursor-grab text-zinc-500 hover:text-ink">
        <GripVertical size={16} />
      </div>
      <div className="flex-1 cursor-pointer" onClick={onEdit}>
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-ink">{field.field_label}</p>
          <button 
            className="text-zinc-500 opacity-0 transition group-hover:opacity-100 hover:text-primary-ink"
            title="تعديل خصائص الحقل"
          >
            <Pen size={13} />
          </button>
        </div>
        <p className="text-[11px] text-muted font-mono mt-0.5">{field.field_name}</p>
      </div>
      <div className="text-[11px] font-semibold text-primary-ink/70 bg-primary-soft px-2 py-0.5 rounded cursor-pointer" onClick={onEdit}>
        {field.field_type}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Sortable Section Item
// ─────────────────────────────────────────────────────────────────────────────

function SortableSection({ sectionName, children, onRename, onDelete, onAddField }: { sectionName: string, children: React.ReactNode, onRename: () => void, onDelete: () => void, onAddField: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `section_${sectionName}` })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-xl border border-line bg-surface/50 p-5 ${
        isDragging ? 'ring-2 ring-primary z-10 relative bg-surface' : ''
      }`}
    >
      <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
        <div className="flex items-center gap-3">
          <div {...attributes} {...listeners} className="cursor-grab text-zinc-500 hover:text-primary-ink transition-colors" title="سحب لترتيب القسم">
            <ArrowUpDown size={18} />
          </div>
          <h2 className="text-lg font-semibold text-ink">{sectionName}</h2>
          <div className="flex items-center gap-1 opacity-50 transition-opacity hover:opacity-100">
            <button onClick={onRename} className="rounded p-1 text-muted hover:bg-zinc-100 hover:text-primary-ink" title="تعديل اسم القسم">
              <Edit2 size={14} />
            </button>
            <button onClick={onDelete} className="rounded p-1 text-muted hover:bg-red-500/10 hover:text-red-700" title="حذف القسم">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
        <button onClick={onAddField} className="text-muted hover:text-primary-ink transition" title="إضافة حقل هنا">
          <Plus size={16} />
        </button>
      </div>
      
      {children}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main Component
// ─────────────────────────────────────────────────────────────────────────────

export default function LayoutBuilderClient({ initialFields }: { initialFields: SystemField[] }) {
  const [selectedModule, setSelectedModule] = useState<CrmModule>('LEADS')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingField, setEditingField] = useState<SystemField | null>(null)
  const [defaultFieldType, setDefaultFieldType] = useState<CustomFieldType>('SINGLE_LINE')
  const [defaultSectionName, setDefaultSectionName] = useState('General')
  const [isSaving, startTransition] = useTransition()

  // State to hold items by section
  const [items, setItems] = useState<Record<string, SystemField[]>>(() => {
    const fields = initialFields.filter((f) => f.module === 'LEADS')
    const grouped: Record<string, SystemField[]> = {}
    fields.forEach((f) => {
      const section = f.section_name || 'General'
      if (!grouped[section]) grouped[section] = []
      grouped[section].push(f)
    })
    return grouped
  })

  // State to hold the order of sections
  const [sectionOrder, setSectionOrder] = useState<string[]>(() => {
    const map = new Map<string, number>()
    initialFields.filter(f => f.module === 'LEADS').forEach(f => {
      const s = f.section_name || 'General'
      if (!map.has(s) || f.display_order < map.get(s)!) {
        map.set(s, f.display_order)
      }
    })
    const order = Array.from(map.entries()).sort((a, b) => a[1] - b[1]).map(x => x[0])
    if (order.length === 0) return ['General']
    return order
  })

  const [activeId, setActiveId] = useState<string | null>(null)

  // Sensors for drag and drop
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  // Handlers for drag and drop
  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string)
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return

    const activeIdStr = active.id as string
    const overIdStr = over.id as string

    // If we are dragging a section, do not handle cross-container logic here
    if (activeIdStr.startsWith('section_')) return

    // Find the containers for fields
    let activeContainer = ''
    let overContainer = ''

    Object.keys(items).forEach((key) => {
      if (items[key].find((f) => f.id === activeIdStr)) activeContainer = key
      if (items[key].find((f) => f.id === overIdStr)) overContainer = key
      if (key === overIdStr) overContainer = key // if hovering over empty container
    })

    if (!activeContainer || !overContainer || activeContainer === overContainer) {
      return
    }

    setItems((prev) => {
      const activeItems = prev[activeContainer]
      const overItems = prev[overContainer]
      const activeIndex = activeItems.findIndex((f) => f.id === activeIdStr)
      const overIndex = overItems.findIndex((f) => f.id === overIdStr)

      let newIndex = overIndex >= 0 ? overIndex : overItems.length

      return {
        ...prev,
        [activeContainer]: [
          ...prev[activeContainer].filter((item) => item.id !== activeIdStr)
        ],
        [overContainer]: [
          ...prev[overContainer].slice(0, newIndex),
          activeItems[activeIndex],
          ...prev[overContainer].slice(newIndex, prev[overContainer].length)
        ]
      }
    })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveId(null)

    if (!over) return

    const activeIdStr = active.id as string
    const overIdStr = over.id as string

    // Handle Section Reordering
    if (activeIdStr.startsWith('section_')) {
      if (activeIdStr !== overIdStr) {
        const activeSection = activeIdStr.replace('section_', '')
        const overSection = overIdStr.replace('section_', '')
        
        setSectionOrder((prev) => {
          const activeIndex = prev.indexOf(activeSection)
          const overIndex = prev.indexOf(overSection)
          return arrayMove(prev, activeIndex, overIndex)
        })
      }
      return
    }

    // Handle Field Reordering
    let activeContainer = ''
    let overContainer = ''

    Object.keys(items).forEach((key) => {
      if (items[key].find((f) => f.id === activeIdStr)) activeContainer = key
      if (items[key].find((f) => f.id === overIdStr)) overContainer = key
      if (key === overIdStr) overContainer = key
    })

    if (!activeContainer || !overContainer) return

    if (activeContainer === overContainer) {
      const activeIndex = items[activeContainer].findIndex((f) => f.id === activeIdStr)
      const overIndex = items[overContainer].findIndex((f) => f.id === overIdStr)

      if (activeIndex !== overIndex) {
        setItems((prev) => ({
          ...prev,
          [activeContainer]: arrayMove(prev[activeContainer], activeIndex, overIndex)
        }))
      }
    }
  }

  const handleSave = () => {
    startTransition(async () => {
      const updates: { id: string; section_name: string; display_order: number }[] = []

      // Calculate global display_order based on section order!
      let globalIndex = 0;
      
      sectionOrder.forEach((sectionName) => {
        const fields = items[sectionName] || []
        fields.forEach((field) => {
          updates.push({
            id: field.id,
            section_name: sectionName,
            display_order: globalIndex++
          })
        })
      })

      const res = await saveLayoutOrder(updates)
      if (res.success) {
        alert('تم حفظ التخطيط بنجاح!')
      } else {
        alert('حدث خطأ أثناء الحفظ: ' + res.error)
      }
    })
  }

  const openNewFieldModal = (type: CustomFieldType, section: string = 'General') => {
    setEditingField(null)
    setDefaultFieldType(type)
    setDefaultSectionName(section)
    setIsModalOpen(true)
  }

  const openEditFieldModal = (field: SystemField) => {
    setEditingField(field)
    setIsModalOpen(true)
  }

  const activeField = useMemo(() => {
    if (!activeId) return null
    if (activeId.startsWith('section_')) return null // Don't show field overlay for section
    for (const section of Object.values(items)) {
      const found = section.find((f) => f.id === activeId)
      if (found) return found
    }
    return null
  }, [activeId, items])

  return (
    <div className="flex h-full flex-col bg-canvas" dir="rtl">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between border-b border-line px-8 py-5">
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
            <Layers size={20} className="text-primary-ink" />
          </div>
          <div>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-500 mb-1" dir="rtl">
              <Link prefetch={false} href="/settings" className="hover:text-ink transition">الإعدادات</Link>
              <ChevronDown size={12} className="rotate-90" />
              <span className="text-zinc-700">مُنشئ التخطيط</span>
            </nav>
            <h1 className="text-xl font-bold text-ink">مُنشئ التخطيط</h1>
            <p className="text-xs text-muted mt-1">تخصيص ترتيب الحقول والأقسام للوحدات النمطية.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={selectedModule}
              onChange={(e) => setSelectedModule(e.target.value as CrmModule)}
              className="appearance-none rounded-lg border border-line bg-surface px-4 py-2 pe-10 text-sm font-semibold text-ink outline-none focus:border-primary focus:ring-1 focus:ring-primary/50"
            >
              <option value="LEADS">العملاء المحتملون</option>
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted" />
          </div>

          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 rounded-lg bg-primary-solid px-5 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-50"
          >
            {isSaving ? 'جاري الحفظ...' : <><Save size={16} /> حفظ التخطيط</>}
          </button>
        </div>
      </header>

      {/* ── Main Workspace ──────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        
        {/* Canvas Area */}
        <div className="flex-1 overflow-y-auto p-8">
          <div className="mx-auto max-w-4xl space-y-6">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragEnd={handleDragEnd}
            >
              <SortableContext id="sections" items={sectionOrder.map(s => `section_${s}`)} strategy={verticalListSortingStrategy}>
                {sectionOrder.map((sectionName) => (
                  <SortableSection
                    key={sectionName}
                    sectionName={sectionName}
                    onRename={() => {
                      const newName = prompt('الاسم الجديد للقسم:', sectionName)
                      if (newName && newName.trim() && newName !== sectionName) {
                        const trimmed = newName.trim()
                        if (sectionOrder.includes(trimmed)) {
                          alert('هذا القسم موجود بالفعل!')
                          return
                        }
                        setItems((prev) => {
                          const newItems = { ...prev }
                          newItems[trimmed] = newItems[sectionName]
                          delete newItems[sectionName]
                          return newItems
                        })
                        setSectionOrder((prev) => prev.map(s => s === sectionName ? trimmed : s))
                      }
                    }}
                    onDelete={() => {
                      const sectionItems = items[sectionName] || []
                      if (sectionItems.length > 0) {
                        alert('لا يمكن حذف القسم! يرجى نقل جميع الحقول إلى قسم آخر أولاً.')
                        return
                      }
                      if (confirm(`هل أنت متأكد من حذف القسم "${sectionName}"؟`)) {
                        setItems((prev) => {
                          const newItems = { ...prev }
                          delete newItems[sectionName]
                          return newItems
                        })
                        setSectionOrder((prev) => prev.filter(s => s !== sectionName))
                      }
                    }}
                    onAddField={() => openNewFieldModal('SINGLE_LINE', sectionName)}
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <SortableContext id={sectionName} items={(items[sectionName] || []).map((f) => f.id)} strategy={verticalListSortingStrategy}>
                        {(items[sectionName] || []).map((field) => (
                          <SortableField 
                            key={field.id} 
                            field={field} 
                            onEdit={() => openEditFieldModal(field)}
                          />
                        ))}
                      </SortableContext>
                    </div>
                    
                    {/* Empty state for droppable area if section is empty */}
                    {(!items[sectionName] || items[sectionName].length === 0) && (
                      <div className="h-20 border-2 border-dashed border-line rounded-lg flex items-center justify-center text-zinc-500 text-sm">
                        اسحب الحقول إلى هنا
                      </div>
                    )}
                  </SortableSection>
                ))}
              </SortableContext>

              <DragOverlay>
                {activeId && !activeId.startsWith('section_') && activeField ? (
                  <SortableField field={activeField} />
                ) : activeId && activeId.startsWith('section_') ? (
                  <div className="rounded-xl border border-primary bg-surface p-5 shadow-xl ring-2 ring-primary opacity-90 h-16 flex items-center">
                    <span className="text-ink font-bold px-4">{activeId.replace('section_', '')}</span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>

            {/* Add New Section Button */}
            <button
              onClick={() => {
                const name = prompt('اسم القسم الجديد:')
                if (name && name.trim()) {
                  const trimmed = name.trim()
                  if (sectionOrder.includes(trimmed)) return alert('القسم موجود مسبقاً.')
                  setItems((prev) => ({ ...prev, [trimmed]: [] }))
                  setSectionOrder((prev) => [...prev, trimmed])
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 py-4 text-sm font-semibold text-muted transition hover:border-primary/50 hover:text-primary-ink hover:bg-primary-soft/60"
            >
              <Plus size={16} />
              إضافة قسم جديد
            </button>
          </div>
        </div>

        {/* Right Palette */}
        <aside className="w-72 border-s border-line bg-surface p-5 overflow-y-auto">
          <h3 className="mb-4 text-sm font-bold text-ink">حقول جديدة</h3>
          <p className="mb-4 text-xs text-muted">انقر على نوع الحقل لإضافته إلى التخطيط.</p>

          <div className="grid grid-cols-1 gap-2">
            {PALETTE_ITEMS.map((item) => (
              <button
                key={item.type}
                onClick={() => openNewFieldModal(item.type)}
                className="flex items-center gap-3 rounded-lg border border-line bg-zinc-50 px-4 py-3 text-start text-sm text-zinc-700 transition hover:bg-primary-soft hover:text-primary-ink hover:border-primary-border"
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </aside>
      </div>

      <FieldBuilderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialData={editingField}
        defaultFieldType={defaultFieldType}
        defaultSectionName={defaultSectionName}
        existingSections={sectionOrder}
        onSuccess={() => {
          setIsModalOpen(false)
          window.location.reload()
        }}
      />
    </div>
  )
}
