'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowRight,
  User,
  Clock,
  MessageSquare,
  Edit2,
  Save,
  X,
  Plus,
  Phone,
  CheckCircle2,
  XCircle,
  PhoneOff,
  Loader2,
  ClipboardList,
  CalendarCheck,
  CalendarClock,
  Trash2,
  Check,
  AlertCircle,
  Bell,
  StickyNote,
  GitCommitHorizontal,
  UserCheck,
  FilePlus,
  RefreshCw,
  MessageCircle,
  DollarSign,
} from 'lucide-react'
import type { SystemField, AppRole, AuditLog, LeadNote, Lead, Profile } from '@/types/database'
import { createClient } from '@/lib/supabase/client'
import { logCall, type CallResult } from '@/app/actions/calls'
import {
  createTask,
  toggleTaskCompletion,
  deleteTask,
  type LeadTask,
} from '@/app/actions/tasks'
import { formatPhoneDisplay } from '@/lib/utils/phone'
import {
  addLeadNote,
  deleteLeadNote,
  type NoteWithAuthor as ServerNoteWithAuthor,
} from '@/app/actions/notes'
import { logWhatsAppInteraction, logPhoneCallInteraction } from '@/app/actions/engagement'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────
type LeadWithOwner = Lead & { owner?: { full_name: string } }
type NoteWithAuthor = LeadNote & { author?: { full_name: string } }

interface LeadProfileClientProps {
  lead:          LeadWithOwner
  systemFields:  SystemField[]
  userRole:      AppRole
  profiles:      { id: string, full_name: string }[]
  auditLogs:     AuditLog[]
  leadNotes:     NoteWithAuthor[]
  currentUserId: string
  initialTasks:  LeadTask[]
  canViewFinancials?: boolean
  /** Server-rendered AI panel (shown between the header and the tabs). */
  aiSlot?: React.ReactNode
  canEdit?: boolean
  canTransfer?: boolean
}

type TabType = 'DETAILS' | 'NOTES' | 'TASKS' | 'HISTORY' | 'FINANCIALS'

// ─────────────────────────────────────────────────────────────────────────────
//  Call Result Config
// ─────────────────────────────────────────────────────────────────────────────
const RESULT_CONFIG: Record<
  CallResult,
  { label: string; icon: React.ReactNode; color: string; bg: string; border: string }
> = {
  ANSWERED:  { label: 'متصل',   icon: <CheckCircle2 size={16} />, color: 'text-emerald-700', bg: 'bg-emerald-500/10', border: 'border-emerald-500/40' },
  NO_ANSWER: { label: 'لم يرد',  icon: <XCircle size={16} />,      color: 'text-red-700',    bg: 'bg-red-500/10',    border: 'border-red-500/40'    },
  BUSY:      { label: 'مشغول',  icon: <PhoneOff size={16} />,     color: 'text-amber-700',   bg: 'bg-amber-500/10',   border: 'border-amber-500/40'   },
}

// ─────────────────────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Format a datetime string in Arabic locale */
function fmtDateTime(d: string): string {
  try {
    return new Date(d).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
      year:   'numeric',
      month:  'short',
      day:    'numeric',
      hour:   '2-digit',
      minute: '2-digit',
    })
  } catch {
    return d
  }
}

/** Returns the datetime-local input value (YYYY-MM-DDTHH:mm) in local time */
function toLocalDatetimeInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Is a task overdue (past due and not completed)? */
function isOverdue(task: LeadTask): boolean {
  if (task.is_completed) return false
  return new Date(task.due_date) < new Date()
}

/** Is a task due today? */
function isDueToday(task: LeadTask): boolean {
  if (task.is_completed) return false
  const due = new Date(task.due_date)
  const now = new Date()
  return (
    due.getFullYear() === now.getFullYear() &&
    due.getMonth()    === now.getMonth()    &&
    due.getDate()     === now.getDate()
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  TasksSection component (self-contained, RTL)
// ─────────────────────────────────────────────────────────────────────────────

function TasksSection({
  leadId,
  initialTasks,
}: {
  leadId:       string
  initialTasks: LeadTask[]
}) {
  const router = useRouter()

  // Local task state — server data is SSR'd; mutations update optimistically
  const [tasks, setTasks] = useState<LeadTask[]>(initialTasks)

  // Form state
  const [newTitle,   setNewTitle]   = useState('')
  const [newDueDate, setNewDueDate] = useState('')
  const [formError,  setFormError]  = useState('')

  // Pending states per task for smooth UX
  const [pendingToggle, setPendingToggle] = useState<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Set<string>>(new Set())
  const [isCreating,    setIsCreating]    = useState(false)

  // ── Derived lists ──────────────────────────────────────────────────────────
  const upcoming  = tasks.filter((t) => !t.is_completed).sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
  const completed = tasks.filter((t) =>  t.is_completed).sort((a, b) => new Date(b.due_date).getTime() - new Date(a.due_date).getTime())

  // ── Create task ────────────────────────────────────────────────────────────
  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    if (!newTitle.trim()) { setFormError('أدخل عنوان المهمة.'); return }
    if (!newDueDate)       { setFormError('اختر تاريخ ووقت الاستحقاق.'); return }

    setIsCreating(true)
    const result = await createTask(leadId, newTitle.trim(), newDueDate)
    setIsCreating(false)

    if (!result.success) {
      setFormError(result.error)
      return
    }

    // Optimistic: add to local list immediately
    setTasks((prev) => [...prev, result.data])
    setNewTitle('')
    setNewDueDate('')
  }

  // ── Toggle completion ──────────────────────────────────────────────────────
  async function handleToggle(task: LeadTask) {
    if (pendingToggle.has(task.id)) return
    setPendingToggle((s) => new Set(s).add(task.id))

    // Optimistic update
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, is_completed: !t.is_completed } : t)),
    )

    const result = await toggleTaskCompletion(task.id, !task.is_completed, leadId)

    if (!result.success) {
      // Revert optimistic
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, is_completed: task.is_completed } : t)),
      )
    }

    setPendingToggle((s) => { const n = new Set(s); n.delete(task.id); return n })
  }

  // ── Delete task ────────────────────────────────────────────────────────────
  async function handleDelete(taskId: string) {
    if (pendingDelete.has(taskId)) return
    setPendingDelete((s) => new Set(s).add(taskId))

    const prevTasks = tasks
    // Optimistic remove
    setTasks((prev) => prev.filter((t) => t.id !== taskId))

    const result = await deleteTask(taskId, leadId)

    if (!result.success) {
      // Revert optimistic remove locally without reloading entire page
      setTasks(prevTasks)
      alert('فشل حذف المهمة: ' + result.error)
    }

    setPendingDelete((s) => { const n = new Set(s); n.delete(taskId); return n })
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6" dir="rtl">

      {/* ── Add Task Form ──────────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-primary-border bg-canvas/60 p-5 shadow-inner">
        <h3 className="mb-4 flex items-center gap-2 text-sm font-bold text-primary-ink">
          <Plus size={15} />
          إضافة مهمة جديدة
        </h3>

        <form onSubmit={handleCreate} className="space-y-3">
          {/* Title input */}
          <div>
            <label htmlFor="task-title" className="mb-1.5 block text-xs font-medium text-muted">
              عنوان المهمة
            </label>
            <input
              id="task-title"
              type="text"
              placeholder="مثال: مكالمة تأكيد الحجز، إرسال عرض الأسعار..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              maxLength={500}
              className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-zinc-500 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/30"
            />
          </div>

          {/* Due date picker */}
          <div>
            <label htmlFor="task-due-date" className="mb-1.5 block text-xs font-medium text-muted">
              تاريخ ووقت الاستحقاق
            </label>
            <input
              id="task-due-date"
              type="datetime-local"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              dir="ltr"
              className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/30 [color-scheme:light]"
            />
          </div>

          {/* Error message */}
          {formError && (
            <p className="flex items-center gap-1.5 text-xs text-red-700">
              <AlertCircle size={13} />
              {formError}
            </p>
          )}

          {/* Submit */}
          <div className="flex justify-end pt-1">
            <button
              id="create-task-btn"
              type="submit"
              disabled={isCreating || !newTitle.trim() || !newDueDate}
              className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover active:scale-95 disabled:pointer-events-none disabled:opacity-50"
            >
              {isCreating ? (
                <><Loader2 size={15} className="animate-spin" /> جاري الإضافة...</>
              ) : (
                <><CalendarCheck size={15} /> إضافة المهمة</>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* ── Upcoming Tasks ────────────────────────────────────────────────── */}
      <div>
        <div className="mb-3 flex items-center gap-2">
          <CalendarClock size={15} className="text-primary-ink" />
          <h3 className="text-sm font-bold text-ink">
            المهام القادمة
          </h3>
          {upcoming.length > 0 && (
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary/15 px-1.5 text-[10px] font-bold text-primary-ink">
              {upcoming.length}
            </span>
          )}
        </div>

        {upcoming.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line py-10 text-center">
            <Bell size={24} className="text-zinc-500" />
            <p className="text-sm text-zinc-500">لا توجد مهام قادمة</p>
          </div>
        ) : (
          <div className="space-y-2">
            {upcoming.map((task) => {
              const overdue = isOverdue(task)
              const today   = isDueToday(task)
              const toggling = pendingToggle.has(task.id)
              const deleting = pendingDelete.has(task.id)

              return (
                <TaskCard
                  key={task.id}
                  task={task}
                  isOverdue={overdue}
                  isDueToday={today}
                  isToggling={toggling}
                  isDeleting={deleting}
                  onToggle={() => handleToggle(task)}
                  onDelete={() => handleDelete(task.id)}
                />
              )
            })}
          </div>
        )}
      </div>

      {/* ── Completed Tasks ───────────────────────────────────────────────── */}
      {completed.length > 0 && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-600" />
            <h3 className="text-sm font-bold text-muted">
              المهام المكتملة ({completed.length})
            </h3>
          </div>
          <div className="space-y-2 opacity-70">
            {completed.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                isOverdue={false}
                isDueToday={false}
                isToggling={pendingToggle.has(task.id)}
                isDeleting={pendingDelete.has(task.id)}
                onToggle={() => handleToggle(task)}
                onDelete={() => handleDelete(task.id)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  TaskCard
// ─────────────────────────────────────────────────────────────────────────────

interface TaskCardProps {
  task:       LeadTask
  isOverdue:  boolean
  isDueToday: boolean
  isToggling: boolean
  isDeleting: boolean
  onToggle:   () => void
  onDelete:   () => void
}

function TaskCard({
  task,
  isOverdue,
  isDueToday,
  isToggling,
  isDeleting,
  onToggle,
  onDelete,
}: TaskCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false)

  let borderColor = 'border-line'
  let dateColor   = 'text-zinc-500'
  let dotColor    = 'bg-zinc-400'

  if (task.is_completed) {
    borderColor = 'border-emerald-500/15'
    dateColor   = 'text-emerald-700'
    dotColor    = 'bg-emerald-500'
  } else if (isOverdue) {
    borderColor = 'border-red-500/30'
    dateColor   = 'text-red-700'
    dotColor    = 'bg-red-500'
  } else if (isDueToday) {
    borderColor = 'border-primary-border'
    dateColor   = 'text-primary-ink'
    dotColor    = 'bg-primary'
  }

  return (
    <div
      className={`group flex items-start gap-3 rounded-xl border px-4 py-3 transition-all ${borderColor} ${
        task.is_completed
          ? 'bg-emerald-500/[0.04]'
          : isOverdue
          ? 'bg-red-500/[0.04]'
          : 'bg-surface/60'
      } ${isDeleting ? 'scale-95 opacity-40' : ''}`}
    >
      {/* Checkbox toggle */}
      <button
        id={`task-toggle-${task.id}`}
        type="button"
        aria-label={task.is_completed ? 'إلغاء اكتمال المهمة' : 'تحديد المهمة كمكتملة'}
        onClick={onToggle}
        disabled={isToggling}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition ${
          task.is_completed
            ? 'border-emerald-500 bg-emerald-500 text-white'
            : isOverdue
            ? 'border-red-500/60 bg-transparent hover:border-red-400'
            : 'border-zinc-300 bg-transparent hover:border-primary'
        } disabled:pointer-events-none`}
      >
        {isToggling ? (
          <Loader2 size={10} className="animate-spin text-ink" />
        ) : task.is_completed ? (
          <Check size={11} strokeWidth={3} />
        ) : null}
      </button>

      {/* Body */}
      <div className="min-w-0 flex-1">
        <p
          className={`text-sm font-medium leading-5 transition ${
            task.is_completed
              ? 'line-through text-zinc-500'
              : isOverdue
              ? 'text-red-700'
              : 'text-ink'
          }`}
        >
          {task.title}
        </p>

        <div className={`mt-1 flex items-center gap-1.5 text-[11px] font-medium ${dateColor}`}>
          {isOverdue && !task.is_completed && (
            <AlertCircle size={11} className="shrink-0" />
          )}
          {isDueToday && !task.is_completed && (
            <Bell size={11} className="shrink-0 animate-pulse" />
          )}
          <span dir="ltr">{fmtDateTime(task.due_date)}</span>
          {isOverdue && !task.is_completed && (
            <span className="rounded-full bg-red-500/15 px-1.5 py-0.5 text-[9px] font-bold text-red-700 ring-1 ring-red-500/20">
              متأخرة
            </span>
          )}
          {isDueToday && !task.is_completed && (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold text-primary-ink ring-1 ring-primary/20">
              اليوم
            </span>
          )}
        </div>
      </div>

      {/* Delete action */}
      <div className="flex shrink-0 items-center gap-1">
        {confirmDelete ? (
          <>
            <button
              type="button"
              id={`task-confirm-delete-${task.id}`}
              onClick={onDelete}
              disabled={isDeleting}
              aria-label="تأكيد الحذف"
              className="rounded-lg bg-red-500/15 px-2 py-1 text-[11px] font-bold text-red-700 ring-1 ring-red-500/20 transition hover:bg-red-500/25"
            >
              {isDeleting ? <Loader2 size={11} className="animate-spin" /> : 'حذف'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              aria-label="إلغاء الحذف"
              className="rounded-lg px-2 py-1 text-[11px] text-zinc-500 transition hover:text-ink"
            >
              إلغاء
            </button>
          </>
        ) : (
          <button
            type="button"
            id={`task-delete-${task.id}`}
            onClick={() => setConfirmDelete(true)}
            disabled={isDeleting}
            aria-label="حذف المهمة"
            className="rounded-lg p-1.5 text-zinc-500 opacity-0 transition group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-700 disabled:pointer-events-none"
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main LeadProfileClient
// ─────────────────────────────────────────────────────────────────────────────

export default function LeadProfileClient({
  lead: initialLead,
  systemFields,
  userRole,
  profiles,
  auditLogs: initialAuditLogs,
  leadNotes: initialNotes,
  currentUserId,
  initialTasks,
  canViewFinancials = false,
  aiSlot,
  canEdit = false,
  canTransfer = false,
}: LeadProfileClientProps) {
  const router = useRouter()
  const supabase = createClient()
  const [lead, setLead] = useState<LeadWithOwner>(initialLead)
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(initialAuditLogs)
  const [activeTab, setActiveTab] = useState<TabType>('DETAILS')
  const [isEditing, setIsEditing] = useState(false)
  const [isBusy, startTransition] = useTransition()

  // ── Call Log Modal ────────────────────────────────────────────────────────
  const [isCallModalOpen, setIsCallModalOpen] = useState(false)
  const [callResult, setCallResult] = useState<CallResult>('ANSWERED')
  const [callNotes, setCallNotes] = useState('')
  const [isLoggingCall, startCallTransition] = useTransition()
  const [callSuccess, setCallSuccess] = useState(false)

  // ── Notes ─────────────────────────────────────────────────────────────────
  const [notes, setNotes] = useState<NoteWithAuthor[]>(initialNotes)
  const [newNote, setNewNote] = useState('')
  const [isSubmittingNote, setIsSubmittingNote] = useState(false)
  const [noteError, setNoteError] = useState('')

  // ── Edit ──────────────────────────────────────────────────────────────────
  const [editData, setEditData] = useState<Record<string, any>>(() => {
    const baseFields = ['lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id']
    const data: Record<string, any> = {
      lead_name:         initialLead.lead_name,
      unified_phone:     initialLead.unified_phone,
      lead_status:       initialLead.lead_status || '',
      lead_source:       initialLead.lead_source || '',
      last_contact_date: initialLead.last_contact_date || '',
      owner_id:          initialLead.owner_id || '',
    }
    if (initialLead.custom_data) {
      Object.keys(initialLead.custom_data).forEach(k => {
        if (!baseFields.includes(k)) {
          data[k] = initialLead.custom_data[k]
        }
      })
    }
    return data
  })

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleSave = async () => {
    startTransition(async () => {
      const baseFields = ['lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id']
      const updatePayload: Record<string, any> = { custom_data: {} }

      Object.keys(editData).forEach((key) => {
        let val = editData[key]
        if (val === '') {
          if (['last_contact_date', 'lead_status', 'lead_source', 'owner_id'].includes(key)) {
            val = null
          }
        }
        if (baseFields.includes(key)) {
          updatePayload[key] = val
        } else {
          updatePayload.custom_data[key] = val
        }
      })

      // If ownership changes, reset is_read to false
      if (updatePayload.owner_id && updatePayload.owner_id !== lead.owner_id) {
        updatePayload.is_read = false
      }

      const { error } = await (supabase.from('leads') as any)
        .update(updatePayload)
        .eq('id', lead.id)

      if (error) {
        alert('حدث خطأ أثناء التحديث: ' + error.message)
      } else {
        // Optimistic local state update: immediately reflect changes without router.refresh()
        const newOwnerProfile = updatePayload.owner_id
          ? profiles.find((p) => p.id === updatePayload.owner_id)
          : null

        const updatedLead: LeadWithOwner = {
          ...lead,
          ...updatePayload,
          owner: updatePayload.owner_id !== undefined
            ? (newOwnerProfile ? { full_name: newOwnerProfile.full_name } : undefined)
            : lead.owner,
          custom_data: {
            ...(lead.custom_data || {}),
            ...(updatePayload.custom_data || {}),
          },
          updated_at: new Date().toISOString(),
        }

        setLead(updatedLead)
        setIsEditing(false)
      }
    })
  }

  const handleAddNote = async () => {
    if (!newNote.trim()) return
    setIsSubmittingNote(true)
    setNoteError('')

    const result = await addLeadNote(lead.id, newNote)

    if (!result.success) {
      setNoteError(result.error)
    } else {
      // Optimistic: prepend to feed immediately
      setNotes((prev) => [result.data as unknown as NoteWithAuthor, ...prev])
      setNewNote('')
    }
    setIsSubmittingNote(false)
  }

  const handleDeleteNote = async (noteId: string) => {
    const prevNotes = notes
    // Optimistic remove
    setNotes((prev) => prev.filter((n) => n.id !== noteId))
    const result = await deleteLeadNote(noteId, lead.id)
    if (!result.success) {
      // Revert on failure
      setNotes(prevNotes)
      alert('فشل حذف الملاحظة: ' + result.error)
    }
  }

  const handleLogCall = () => {
    startCallTransition(async () => {
      const result = await logCall({
        lead_id:     lead.id,
        lead_name:   lead.lead_name,
        call_result: callResult,
        notes:       callNotes || undefined,
      })

      if (result.success) {
        setCallSuccess(true)
        setTimeout(() => {
          setIsCallModalOpen(false)
          setCallSuccess(false)
          setCallNotes('')
          setCallResult('ANSWERED')
        }, 1200)
      } else {
        alert('فشل تسجيل المكالمة: ' + result.error)
      }
    })
  }

  const handleWhatsAppClick = () => {
    if (!lead.unified_phone) return
    const digitsOnly = lead.unified_phone.replace(/\D/g, '')
    // Open in new tab
    window.open(`https://wa.me/${digitsOnly}`, '_blank')
    // Log asynchronously
    logWhatsAppInteraction(lead.id, lead.lead_name)
  }

  // ── Field helpers ──────────────────────────────────────────────────────────
  const getFieldLabel = (fieldName: string) => {
    const sys = systemFields.find((f) => f.field_name === fieldName)
    if (sys) return sys.field_label
    const baseLabels: Record<string, string> = {
      lead_name:         'اسم العميل',
      unified_phone:     'الهاتف الموحد',
      lead_status:       'الحالة',
      lead_source:       'المصدر',
      last_contact_date: 'آخر اتصال',
      owner_id:          'الموظف المسؤول',
      is_read:           'حالة القراءة',
    }
    return baseLabels[fieldName] || fieldName
  }

  const getOptions = (field: SystemField): string[] => {
    if (!field.options || !Array.isArray(field.options)) return []
    return field.options.filter((o): o is string => typeof o === 'string')
  }

  const renderEditField = (fieldName: string) => {
    const fieldDef = systemFields.find((f) => f.field_name === fieldName)
    const val = editData[fieldName] || ''
    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setEditData({ ...editData, [fieldName]: e.target.value })

    const baseCls =
      'w-full rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none'

    if (fieldDef?.field_type === 'PICKLIST' || fieldDef?.field_type === 'RADIO_BUTTON') {
      const opts = getOptions(fieldDef)
      return (
        <select value={val} onChange={handleChange} className={baseCls}>
          <option value="">— غير محدد —</option>
          {opts.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )
    }

    if (fieldDef?.field_type === 'DATE') {
      return <input type="date" value={val} onChange={handleChange} className={baseCls} />
    }

    if (fieldDef?.field_type === 'DATETIME') {
      return <input type="datetime-local" value={val} onChange={handleChange} className={baseCls} />
    }

    if (fieldDef?.field_type === 'LOOKUP' && fieldDef.field_name === 'owner_id') {
      if (!canTransfer) return null;
      return (
        <select value={val} onChange={handleChange} className={baseCls}>
          <option value="">— غير محدد —</option>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || 'بدون اسم'}</option>)}
        </select>
      )
    }

    return <input type="text" value={val} onChange={handleChange} className={baseCls} />
  }

  // Count overdue / due-today for tab badge
  const overdueCount = initialTasks.filter(
    (t) => !t.is_completed && new Date(t.due_date) < new Date(),
  ).length

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-canvas pb-20">
      <div className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-5xl px-6 py-8">

        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4 sm:items-center">
            <Link prefetch={false}
              href="/leads"
              className="mt-1 flex shrink-0 h-10 w-10 items-center justify-center rounded-xl bg-zinc-50 text-muted transition hover:bg-zinc-100 hover:text-ink sm:mt-0"
            >
              <ArrowRight size={20} />
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-ink">{lead.lead_name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <a
                  href={`tel:${formatPhoneDisplay(lead.unified_phone).replace(/[^\d+]/g, '')}`}
                  onClick={() => logPhoneCallInteraction(lead.id, lead.lead_name)}
                  className="inline-flex items-center gap-1.5 font-mono text-sm text-primary-ink transition-colors hover:text-blue-700 cursor-pointer"
                  dir="ltr"
                >
                  <Phone size={14} />
                  {formatPhoneDisplay(lead.unified_phone)}
                </a>
                <button
                  onClick={() => setIsCallModalOpen(true)}
                  title="تسجيل نتيجة مكالمة"
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-500/20 transition hover:bg-emerald-500/20 hover:text-emerald-700 active:scale-95"
                >
                  <Phone size={12} />
                  سجّل مكالمة
                </button>
                <button
                  onClick={handleWhatsAppClick}
                  title="تواصل عبر واتساب"
                  className="flex items-center gap-1.5 rounded-lg bg-[#25D366]/10 px-2.5 py-1 text-xs font-bold text-[#075E54] ring-1 ring-[#25D366]/30 transition hover:bg-[#25D366]/20 hover:text-[#075E54] active:scale-95"
                >
                  <MessageCircle size={12} />
                  واتساب
                </button>
              </div>
            </div>
          </div>

          {canEdit && !isEditing && (
            <button
              onClick={() => setIsEditing(true)}
              className="flex items-center gap-2 rounded-xl bg-zinc-50 px-4 py-2 text-sm font-semibold text-ink ring-1 ring-line transition hover:bg-zinc-100"
            >
              <Edit2 size={16} />
              تعديل العميل
            </button>
          )}

          {isEditing && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsEditing(false)}
                disabled={isBusy}
                className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-muted transition hover:bg-zinc-50 hover:text-ink"
              >
                <X size={16} />
                إلغاء
              </button>
              <button
                onClick={handleSave}
                disabled={isBusy}
                className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover"
              >
                <Save size={16} />
                {isBusy ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          )}
        </div>

        {aiSlot}

        {/* ── Tabs ───────────────────────────────────────────────────────── */}
        <div className="mb-8 flex w-full space-x-1 space-x-reverse overflow-x-auto rounded-xl bg-surface/50 p-1 ring-1 ring-line hide-scrollbar">
          {([
            { key: 'DETAILS', label: 'بيانات العميل',                    icon: <User size={15} /> },
            { key: 'TASKS',   label: 'المهام والمتابعة',                   icon: <ClipboardList size={15} />, badge: overdueCount },
            { key: 'NOTES',   label: `الملاحظات (${notes.length})`,       icon: <MessageSquare size={15} /> },
            { key: 'HISTORY', label: 'سجل النشاطات',                      icon: <Clock size={15} /> },
            ...(canViewFinancials ? [{ key: 'FINANCIALS', label: 'الماليات', icon: <DollarSign size={15} /> }] : []),
          ] as const).map((tab) => {
            const isActive = activeTab === tab.key
            return (
              <button
                key={tab.key}
                id={`tab-${tab.key.toLowerCase()}`}
                onClick={() => setActiveTab(tab.key as TabType)}
                className={`relative flex min-w-[120px] flex-1 items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-zinc-100 text-ink shadow'
                    : 'text-muted hover:bg-zinc-50 hover:text-ink'
                }`}
              >
                {tab.icon}
                {tab.label}
                {'badge' in tab && tab.badge > 0 && (
                  <span className="absolute -top-1 -end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow">
                    {tab.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* ── Content ────────────────────────────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-surface/80 p-6 shadow-xl backdrop-blur-xl">

          {/* TAB: DETAILS */}
          {activeTab === 'DETAILS' && (
            <div className="space-y-8">
              {Array.from(new Set(systemFields.map(f => f.section_name || 'المعلومات الأساسية'))).map((sectionName) => {
                const sectionFields = systemFields.filter((f) => (f.section_name || 'المعلومات الأساسية') === sectionName);
                if (sectionFields.length === 0) return null;
                
                return (
                  <section key={sectionName}>
                    <h3 className="mb-4 text-lg font-semibold text-primary-ink">{sectionName}</h3>
                    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                      {sectionFields.map((field) => {
                        if (field.field_name === 'owner_id' && !canTransfer) return null;
                        return (
                        <div key={field.id}>
                          <label className="mb-1.5 block text-xs font-medium text-muted">
                            {field.field_label}
                          </label>
                          {isEditing ? (
                            renderEditField(field.field_name)
                          ) : (
                            <div className="mt-1">
                              {field.field_name === 'lead_name' && <p className="text-sm font-medium text-ink">{lead.lead_name || '—'}</p>}
                              {field.field_name === 'unified_phone' && (
                                lead.unified_phone ? (
                                  <a
                                    href={`tel:${formatPhoneDisplay(lead.unified_phone).replace(/[^\d+]/g, '')}`}
                                    onClick={() => logPhoneCallInteraction(lead.id, lead.lead_name)}
                                    className="inline-flex items-center gap-1.5 font-mono text-sm text-ink transition-colors hover:text-blue-700 cursor-pointer group/phone"
                                  >
                                    <Phone size={14} className="text-blue-700 transition-colors group-hover/phone:text-blue-400" />
                                    <span dir="ltr">{formatPhoneDisplay(lead.unified_phone)}</span>
                                  </a>
                                ) : <p className="text-sm text-zinc-500">—</p>
                              )}
                              {field.field_name === 'lead_status' && (
                                <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary-ink ring-1 ring-primary/20">
                                  {lead.lead_status || '—'}
                                </span>
                              )}
                              {field.field_name === 'last_contact_date' && <p className="text-sm text-ink">{lead.last_contact_date || '—'}</p>}
                              {field.field_name === 'lead_source' && <p className="text-sm text-ink">{lead.lead_source || '—'}</p>}
                              {field.field_name === 'owner_id' && <p className="text-sm text-ink">{lead.owner?.full_name || '—'}</p>}
                              
                              {!['lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id'].includes(field.field_name) && (
                                <p className="text-sm text-ink">
                                  {lead.custom_data?.[field.field_name] !== undefined && lead.custom_data?.[field.field_name] !== null && lead.custom_data?.[field.field_name] !== '' 
                                    ? String(lead.custom_data?.[field.field_name]) 
                                    : '—'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                        )
                      })}
                    </div>
                  </section>
                )
              })}
            </div>
          )}

          {/* TAB: TASKS */}
          {activeTab === 'TASKS' && (
            <TasksSection leadId={lead.id} initialTasks={initialTasks} />
          )}

          {/* TAB: NOTES */}
          {activeTab === 'NOTES' && (
            <div className="space-y-6" dir="rtl">

              {/* ── Compose Box ─── */}
              <div className="rounded-2xl border border-line bg-canvas/80 p-4 ring-1 ring-line shadow-inner">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
                    <StickyNote size={14} className="text-primary-ink" />
                  </div>
                  <div className="flex-1">
                    <textarea
                      id="note-input"
                      value={newNote}
                      onChange={(e) => { setNewNote(e.target.value); setNoteError('') }}
                      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleAddNote() }}
                      placeholder="اكتب ملاحظتك هنا... (Ctrl+Enter للإرسال السريع)"
                      maxLength={5000}
                      rows={3}
                      className="w-full resize-none rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink placeholder:text-zinc-500 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/20"
                    />
                    {noteError && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-700">
                        <AlertCircle size={12} />{noteError}
                      </p>
                    )}
                    <div className="mt-2 flex items-center justify-between">
                      <span className={`text-[11px] tabular-nums ${ newNote.length > 4800 ? 'text-red-700' : 'text-zinc-500' }`}>
                        {newNote.length} / 5000
                      </span>
                      <button
                        id="add-note-btn"
                        onClick={handleAddNote}
                        disabled={!newNote.trim() || isSubmittingNote}
                        className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary-solid-hover active:scale-95 disabled:pointer-events-none disabled:opacity-50"
                      >
                        {isSubmittingNote ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                        إضافة الملاحظة
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── Notes Feed ─── */}
              {notes.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line py-12 text-center">
                  <MessageSquare size={28} className="text-zinc-400" />
                  <p className="text-sm text-zinc-500">لا توجد ملاحظات مسجلة بعد.</p>
                  <p className="text-xs text-zinc-500">أضف أول ملاحظة باستخدام النموذج أعلاه.</p>
                </div>
              ) : (
                <div className="relative space-y-1 border-r-2 border-primary-border pr-5">
                  {notes.map((note, idx) => {
                    const isOwn = note.created_by === currentUserId
                    const relTime = (() => {
                      const diff = Date.now() - new Date(note.created_at).getTime()
                      const mins = Math.floor(diff / 60_000)
                      if (mins < 1) return 'الآن'
                      if (mins < 60) return `منذ ${mins} دقيقة`
                      const hrs = Math.floor(mins / 60)
                      if (hrs < 24) return `منذ ${hrs} ساعة`
                      const days = Math.floor(hrs / 24)
                      return `منذ ${days} يوم`
                    })()

                    return (
                      <div key={note.id} className="group relative pb-4">
                        {/* Timeline dot */}
                        <div className="absolute -right-[21px] top-3 h-3 w-3 rounded-full border-2 border-line bg-primary ring-2 ring-primary/20" />

                        <div className="rounded-2xl border border-line bg-surface/60 p-4 transition hover:border-line">
                          {/* Note header */}
                          <div className="mb-2.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-[10px] font-bold text-primary-ink">
                                {(note.author?.full_name || 'م').charAt(0)}
                              </div>
                              <span className="text-xs font-semibold text-zinc-700">
                                {note.author?.full_name || 'مستخدم غير معروف'}
                              </span>
                              {isOwn && (
                                <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold text-primary-ink ring-1 ring-primary/15">
                                  أنت
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <time
                                dateTime={note.created_at}
                                title={new Date(note.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                                className="text-[11px] text-zinc-500"
                              >
                                {relTime}
                              </time>
                              {isOwn && (
                                <button
                                  id={`delete-note-${note.id}`}
                                  type="button"
                                  aria-label="حذف الملاحظة"
                                  onClick={() => handleDeleteNote(note.id)}
                                  className="rounded-lg p-1 text-zinc-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-700"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Note body */}
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                            {note.note_text}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: HISTORY */}
          {activeTab === 'HISTORY' && (
            <div className="space-y-2" dir="rtl">
              {auditLogs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line py-12 text-center">
                  <Clock size={28} className="text-zinc-400" />
                  <p className="text-sm text-zinc-500">لا يوجد سجل نشاطات متاح.</p>
                </div>
              ) : (
                <div className="relative space-y-1 border-r-2 border-line pr-5">
                  {auditLogs.map((log) => {
                    const isInsert = log.action === 'INSERT'
                    const isDelete = log.action === 'DELETE'
                    const authorName = (log as any).user?.full_name || 'مستخدم غير معروف'

                    const oldDataRaw = (log as any).details?.old
                    const newDataRaw = (log as any).details?.new
                    const oldData = (typeof oldDataRaw === 'string' ? JSON.parse(oldDataRaw) : oldDataRaw) || {}
                    const newData = (typeof newDataRaw === 'string' ? JSON.parse(newDataRaw) : newDataRaw) || {}
                    const oldFlat = { ...(oldData?.custom_data || {}), ...oldData }
                    const newFlat = { ...(newData?.custom_data || {}), ...newData }
                    delete oldFlat.custom_data; delete newFlat.custom_data
                    delete oldFlat.updated_at;  delete newFlat.updated_at
                    const isOwnerAction = log.user_id === lead.owner_id
                    const changes = Object.keys(newFlat).filter((key) => {
                      if (oldFlat[key] === newFlat[key]) return false
                      if (key === 'is_read') return isOwnerAction
                      return true
                    })

                    if (!isInsert && !isDelete && log.action === 'UPDATE' && changes.length === 0 && !(log.details as any)?.message) {
                      return null
                    }

                    // Build a readable narrative sentence
                    const narratives: string[] = []
                    if (!isInsert && !isDelete) {
                      changes.forEach((key) => {
                        const label = getFieldLabel(key)
                        let from  = String(oldFlat[key] || '—').trim()
                        let to    = String(newFlat[key] || '—').trim()

                        if (key === 'owner_id' && profiles) {
                          const fromMember = profiles.find(m => String(m.id).trim() === from)
                          const toMember = profiles.find(m => String(m.id).trim() === to)
                          if (fromMember) from = fromMember.full_name
                          if (toMember) to = toMember.full_name
                        }
                        
                        if (key === 'is_read') {
                          from = from === 'true' ? 'مقروء' : 'غير مقروء'
                          to = to === 'true' ? 'مقروء' : 'غير مقروء'
                        }

                        narratives.push(`${label}: ${from} ← ${to}`)
                      })
                    }

                    // Icon + color per action
                    const actionMeta = isInsert
                      ? { icon: <FilePlus size={14} />,         dot: 'bg-emerald-500', ring: 'ring-emerald-500/20', label: 'تم إنشاء العميل',    color: 'text-emerald-700' }
                      : isDelete
                      ? { icon: <Trash2 size={14} />,           dot: 'bg-red-500',    ring: 'ring-red-500/20',    label: 'تم حذف العميل',     color: 'text-red-700'    }
                      : log.action === 'PHONE_CALL'
                      ? { icon: <Phone size={14} />,            dot: 'bg-blue-500',    ring: 'ring-blue-500/20',    label: (log.details as any)?.message || 'مكالمة هاتفية', color: 'text-blue-700' }
                      : log.action === 'WHATSAPP_CHAT'
                      ? { icon: <MessageCircle size={14} />,    dot: 'bg-[#25D366]',   ring: 'ring-[#25D366]/20',   label: (log.details as any)?.message || 'محادثة واتساب', color: 'text-[#128C7E]' }
                      : changes.includes('owner_id')
                      ? { icon: <UserCheck size={14} />,        dot: 'bg-blue-600', ring: 'ring-blue-500/20', label: 'تم تغيير المسؤول', color: 'text-blue-700'    }
                      : { icon: <GitCommitHorizontal size={14} />, dot: 'bg-zinc-400', ring: 'ring-zinc-500/20', label: 'تم تعديل البيانات', color: 'text-muted'  }

                    const relTime = (() => {
                      const diff = Date.now() - new Date(log.created_at).getTime()
                      const mins = Math.floor(diff / 60_000)
                      if (mins < 1) return 'الآن'
                      if (mins < 60) return `منذ ${mins} دقيقة`
                      const hrs = Math.floor(mins / 60)
                      if (hrs < 24) return `منذ ${hrs} ساعة`
                      return new Date(log.created_at).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' })
                    })()

                    return (
                      <div key={log.id} className="group relative pb-3">
                        {/* Timeline dot */}
                        <div className={`absolute -right-[21px] top-3.5 h-3 w-3 rounded-full border-2 border-line ${actionMeta.dot} ring-2 ${actionMeta.ring}`} />

                        <div className="rounded-2xl border border-line bg-surface/40 p-4 transition group-hover:border-line">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                              {/* Action icon */}
                              <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-zinc-50 ${actionMeta.color}`}>
                                {actionMeta.icon}
                              </div>
                              <div>
                                {/* Narrative headline */}
                                <p className="text-sm font-semibold text-ink">{actionMeta.label}</p>
                                <p className="mt-0.5 text-xs text-zinc-500">
                                  بواسطة{' '}
                                  <span className="font-medium text-muted">{authorName}</span>
                                </p>
                              </div>
                            </div>
                            {/* Timestamp */}
                            <time
                              dateTime={log.created_at}
                              title={new Date(log.created_at).toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                              className="shrink-0 text-[11px] text-zinc-500"
                            >
                              {relTime}
                            </time>
                          </div>

                          {/* Change details */}
                          {narratives.length > 0 && (
                            <div className="mt-3 space-y-1.5 rounded-xl bg-canvas/60 p-3 ring-1 ring-line">
                              {changes.map((key) => {
                                let fromVal = String(oldFlat[key] || '—').trim()
                                let toVal = String(newFlat[key] || '—').trim()

                                if (key === 'owner_id' && profiles) {
                                  const fromMember = profiles.find(m => String(m.id).trim() === fromVal)
                                  const toMember = profiles.find(m => String(m.id).trim() === toVal)
                                  if (fromMember) fromVal = fromMember.full_name
                                  if (toMember) toVal = toMember.full_name
                                }
                                
                                if (key === 'is_read') {
                                  fromVal = fromVal === 'true' ? 'مقروء' : 'غير مقروء'
                                  toVal = toVal === 'true' ? 'مقروء' : 'غير مقروء'
                                }

                                return (
                                  <div key={key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                    <span className="font-medium text-zinc-500">{getFieldLabel(key)}:</span>
                                    <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-red-700 line-through">
                                      {fromVal}
                                    </span>
                                    <ArrowRight size={10} className="text-zinc-500" />
                                    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-700">
                                      {toVal}
                                    </span>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: FINANCIALS */}
          {activeTab === 'FINANCIALS' && canViewFinancials && (
            <div className="space-y-6" dir="rtl">
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line py-12 text-center">
                <DollarSign size={28} className="text-zinc-400" />
                <p className="text-sm text-zinc-500">البيانات المالية الخاصة بالعميل ستظهر هنا.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Quick Call Log Modal ─────────────────────────────────────────────── */}
      {isCallModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface shadow-2xl" dir="rtl">

            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 ring-1 ring-emerald-500/20">
                  <Phone size={16} className="text-emerald-700" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">{lead.lead_name}</p>
                  <p className="font-mono text-xs text-muted">{lead.unified_phone}</p>
                </div>
              </div>
              <button
                onClick={() => { setIsCallModalOpen(false); setCallNotes(''); setCallResult('ANSWERED') }}
                className="rounded-lg p-1.5 text-muted hover:bg-zinc-100 hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 px-5 py-5">
              {callSuccess ? (
                <div className="flex flex-col items-center gap-3 py-4 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 ring-2 ring-emerald-500/30">
                    <CheckCircle2 size={28} className="text-emerald-700" />
                  </div>
                  <p className="font-bold text-ink">تم تسجيل المكالمة ✓</p>
                </div>
              ) : (
                <>
                  <div>
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                      نتيجة المكالمة
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(Object.keys(RESULT_CONFIG) as CallResult[]).map((result) => {
                        const cfg = RESULT_CONFIG[result]
                        const isSelected = callResult === result
                        return (
                          <button
                            key={result}
                            onClick={() => setCallResult(result)}
                            className={`flex flex-col items-center justify-center gap-2 rounded-xl border py-3.5 transition-all ${
                              isSelected
                                ? `${cfg.border} ${cfg.color} ${cfg.bg}`
                                : 'border-line text-zinc-500 hover:bg-zinc-50 hover:text-zinc-700'
                            }`}
                          >
                            {cfg.icon}
                            <span className="text-xs font-bold">{cfg.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                      ملاحظة (اختياري)
                    </p>
                    <textarea
                      rows={2}
                      value={callNotes}
                      onChange={(e) => setCallNotes(e.target.value)}
                      placeholder="سبب عدم الرد، موعد المعاودة..."
                      className="w-full resize-none rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink placeholder:text-zinc-500 outline-none focus:border-primary"
                    />
                  </div>
                </>
              )}
            </div>

            {!callSuccess && (
              <div className="flex items-center justify-end gap-3 border-t border-line px-5 py-4">
                <button
                  onClick={() => { setIsCallModalOpen(false); setCallNotes(''); setCallResult('ANSWERED') }}
                  className="rounded-lg px-4 py-2 text-sm text-muted hover:text-ink"
                >
                  إلغاء
                </button>
                <button
                  onClick={handleLogCall}
                  disabled={isLoggingCall}
                  className="flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-400 disabled:opacity-60"
                >
                  {isLoggingCall ? <Loader2 size={15} className="animate-spin" /> : <Phone size={15} />}
                  تسجيل
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
