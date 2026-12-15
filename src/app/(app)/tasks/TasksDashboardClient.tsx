'use client'

import { useState, useTransition, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import {
  CalendarCheck2,
  AlertTriangle,
  Clock,
  CalendarClock,
  Phone,
  Check,
  Loader2,
  RefreshCw,
  ClipboardList,
  ArrowUpRight,
  Bell,
  CheckCircle2,
} from 'lucide-react'
import type { AppRole } from '@/types/database'
import { toggleTaskCompletion } from '@/app/actions/tasks'
import { formatPhoneDisplay } from '@/lib/utils/phone'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────

export interface TaskWithLead {
  id:           string
  lead_id:      string
  owner_id:     string
  title:        string
  due_date:     string
  is_completed: boolean
  created_at:   string
  lead: {
    id:           string
    lead_name:    string
    unified_phone: string
    lead_status:  string | null
  } | null
}

interface TasksDashboardClientProps {
  overdueTasks:  TaskWithLead[]
  todayTasks:    TaskWithLead[]
  upcomingTasks: TaskWithLead[]
  userRole:      AppRole
  currentUserId: string
}

// ─────────────────────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────────────────────

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
      hour:   '2-digit',
      minute: '2-digit',
    })
  } catch { return '' }
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
      weekday: 'long',
      day:     'numeric',
      month:   'long',
    })
  } catch { return iso }
}

function fmtRelative(iso: string): string {
  const diff = Math.abs(Date.now() - new Date(iso).getTime())
  const hours = Math.floor(diff / 3_600_000)
  if (hours < 24) return `منذ ${hours} ساعة`
  const days = Math.floor(diff / 86_400_000)
  return `منذ ${days} يوم`
}

// ─────────────────────────────────────────────────────────────────────────────
//  Task Card
// ─────────────────────────────────────────────────────────────────────────────

interface TaskCardProps {
  task:         TaskWithLead
  variant:      'overdue' | 'today' | 'upcoming'
  onComplete:   (taskId: string, leadId: string) => void
  isCompleting: boolean
}

function TaskCard({ task, variant, onComplete, isCompleting }: TaskCardProps) {
  const variantStyles = {
    overdue: {
      card:     'border-red-500/25 bg-red-500/[0.04] hover:border-red-500/40',
      dot:      'bg-red-500',
      timeBg:   'bg-red-500/10 text-red-700 ring-red-500/20',
      badge:    'bg-red-500/15 text-red-700 ring-red-500/20',
      badgeText:'متأخرة',
      checkHover: 'hover:border-red-400 hover:bg-red-500/10',
    },
    today: {
      card:     'border-primary-border bg-primary-soft/60 hover:border-primary/50',
      dot:      'bg-primary',
      timeBg:   'bg-primary-soft text-primary-ink ring-primary/20',
      badge:    'bg-primary/15 text-primary-ink ring-primary/20',
      badgeText:'اليوم',
      checkHover: 'hover:border-primary hover:bg-primary-soft',
    },
    upcoming: {
      card:     'border-line bg-surface/50 hover:border-line',
      dot:      'bg-zinc-400',
      timeBg:   'bg-zinc-50 text-muted ring-line',
      badge:    'bg-zinc-50 text-zinc-500 ring-line',
      badgeText:'قادمة',
      checkHover: 'hover:border-primary hover:bg-primary-soft',
    },
  }

  const s = variantStyles[variant]

  return (
    <div
      className={`group relative flex gap-4 rounded-2xl border p-4 transition-all duration-200 ${s.card}`}
    >
      {/* Colored dot accent */}
      <div className={`mt-1 h-2 w-2 shrink-0 rounded-full ${s.dot} ring-2 ring-offset-2 ring-offset-white ring-${s.dot}/30`} />

      {/* Body */}
      <div className="min-w-0 flex-1 space-y-2">

        {/* Title row */}
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-semibold leading-5 text-ink">
            {task.title}
          </p>
          {/* Time badge */}
          <span
            className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold ring-1 ${s.timeBg}`}
            dir="ltr"
          >
            {fmtTime(task.due_date)}
          </span>
        </div>

        {/* Lead info row */}
        {task.lead && (
          <div className="flex flex-wrap items-center gap-2">
            <Link prefetch={false}
              href={`/leads/${task.lead.id}`}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-50 px-2.5 py-1 text-xs font-semibold text-zinc-700 ring-1 ring-line transition hover:bg-zinc-100 hover:text-primary-ink hover:ring-primary/20"
            >
              {task.lead.lead_name}
              <ArrowUpRight size={11} className="shrink-0 text-zinc-500" />
            </Link>
            <a
              href={`tel:${formatPhoneDisplay(task.lead.unified_phone).replace(/[^\d+]/g, '')}`}
              className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 transition hover:text-blue-700"
            >
              <Phone size={11} className="shrink-0" />
              {formatPhoneDisplay(task.lead.unified_phone)}
            </a>
            {task.lead.lead_status && (
              <span className="rounded-full bg-zinc-50 px-2 py-0.5 text-[10px] text-zinc-500 ring-1 ring-line">
                {task.lead.lead_status}
              </span>
            )}
          </div>
        )}

        {/* Date info for overdue */}
        {variant === 'overdue' && (
          <p className="text-[11px] text-red-600/70">
            {fmtDate(task.due_date)} · {fmtRelative(task.due_date)}
          </p>
        )}
        {variant === 'upcoming' && (
          <p className="text-[11px] text-zinc-500">
            {fmtDate(task.due_date)}
          </p>
        )}
      </div>

      {/* Complete checkbox */}
      <button
        id={`complete-task-${task.id}`}
        type="button"
        aria-label="تحديد المهمة كمكتملة"
        onClick={() => task.lead && onComplete(task.id, task.lead.id)}
        disabled={isCompleting}
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 border-line bg-transparent transition-all ${s.checkHover} disabled:pointer-events-none disabled:opacity-50`}
      >
        {isCompleting ? (
          <Loader2 size={12} className="animate-spin text-muted" />
        ) : (
          <Check size={12} className="text-transparent group-hover:text-muted transition-colors" strokeWidth={3} />
        )}
      </button>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Section Header
// ─────────────────────────────────────────────────────────────────────────────

function SectionHeader({
  icon,
  title,
  count,
  variant,
}: {
  icon:    React.ReactNode
  title:   string
  count:   number
  variant: 'overdue' | 'today' | 'upcoming'
}) {
  const badgeColors = {
    overdue:  'bg-red-500/15 text-red-700 ring-red-500/20',
    today:    'bg-primary/15 text-primary-ink ring-primary/20',
    upcoming: 'bg-zinc-50 text-zinc-500 ring-line',
  }
  const iconColors = {
    overdue:  'text-red-700',
    today:    'text-primary-ink',
    upcoming: 'text-muted',
  }
  const dividerColors = {
    overdue:  'bg-red-500/20',
    today:    'bg-primary/15',
    upcoming: 'bg-zinc-100',
  }

  return (
    <div className="mb-4 flex items-center gap-3">
      <span className={iconColors[variant]}>{icon}</span>
      <h2 className="text-sm font-bold text-ink">{title}</h2>
      <span className={`flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold ring-1 ${badgeColors[variant]}`}>
        {count}
      </span>
      <div className={`flex-1 h-px ${dividerColors[variant]}`} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Empty Column State
// ─────────────────────────────────────────────────────────────────────────────

function EmptyColumnState({ variant }: { variant: 'overdue' | 'today' | 'upcoming' }) {
  const configs = {
    overdue:  { icon: <CheckCircle2 size={28} />, text: 'لا توجد مهام متأخرة 🎉',  color: 'text-red-900/50' },
    today:    { icon: <Bell size={28} />,          text: 'لا توجد مهام اليوم',        color: 'text-zinc-500' },
    upcoming: { icon: <CalendarClock size={28} />, text: 'لا توجد مهام قادمة',        color: 'text-zinc-400' },
  }
  const c = configs[variant]
  return (
    <div className={`flex flex-col items-center gap-3 rounded-xl border border-dashed border-line py-10 text-center ${c.color}`}>
      {c.icon}
      <p className="text-xs font-medium">{c.text}</p>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main Dashboard
// ─────────────────────────────────────────────────────────────────────────────

export default function TasksDashboardClient({
  overdueTasks: initialOverdue,
  todayTasks:   initialToday,
  upcomingTasks: initialUpcoming,
  userRole,
  currentUserId,
}: TasksDashboardClientProps) {
  // Local state — removed tasks disappear optimistically
  const [overdue,  setOverdue]  = useState<TaskWithLead[]>(initialOverdue)
  const [today,    setToday]    = useState<TaskWithLead[]>(initialToday)
  const [upcoming, setUpcoming] = useState<TaskWithLead[]>(initialUpcoming)

  // Track which tasks are being completed
  const [completing, setCompleting] = useState<Set<string>>(new Set())

  // Refresh transition state
  const [isRefreshing, startRefresh] = useTransition()

  const supabase = createClient()

  // ── Classify helper (mirrors the server-side logic in page.tsx) ─────────────
  const classifyTasks = useCallback((tasks: TaskWithLead[]) => {
    const now   = new Date()
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    const end   = new Date(now)
    end.setHours(23, 59, 59, 999)

    const overdueBucket:  TaskWithLead[] = []
    const todayBucket:    TaskWithLead[] = []
    const upcomingBucket: TaskWithLead[] = []

    for (const t of tasks) {
      const due = new Date(t.due_date)
      if (due < start)     overdueBucket.push(t)
      else if (due <= end) todayBucket.push(t)
      else                 upcomingBucket.push(t)
    }

    overdueBucket.sort((a, b)  => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    todayBucket.sort((a, b)    => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    upcomingBucket.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())

    return { overdue: overdueBucket, today: todayBucket, upcoming: upcomingBucket }
  }, [])

  // ── Client-side task fetch — no server round-trip ────────────────────────────
  const fetchTasks = useCallback(async () => {
    try {
      const { data, error } = await (supabase as any)
        .from('lead_tasks')
        .select(`
          id, lead_id, owner_id, title, due_date, is_completed, created_at,
          lead:leads!lead_id ( id, lead_name, unified_phone, lead_status )
        `)
        .eq('owner_id', currentUserId)
        .eq('is_completed', false)
        .order('due_date', { ascending: true })

      if (!error && data) {
        const { overdue: o, today: t, upcoming: u } = classifyTasks(data as TaskWithLead[])
        setOverdue(o)
        setToday(t)
        setUpcoming(u)
      } else if (error) {
        console.error('[TasksRealtime] fetchTasks error:', error.message)
      }
    } catch (err) {
      console.warn('[TasksRealtime] fetchTasks failed:', err)
    }
  }, [currentUserId, classifyTasks]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Realtime subscription on lead_tasks ───────────────────────────────────
  useEffect(() => {
    const channel = (supabase as any)
      .channel(`tasks-realtime-${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'lead_tasks',
          filter: `owner_id=eq.${currentUserId}`,
        },
        (payload: { eventType: string; new: TaskWithLead; old: { id: string } }) => {
          if (payload.eventType === 'INSERT') {
            // Fetch the full task with lead join (Realtime payload lacks joined columns)
            fetchTasks()
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new
            if (updated.is_completed) {
              // Task was completed — remove from all buckets
              const remove = (list: TaskWithLead[]) => list.filter((t) => t.id !== updated.id)
              setOverdue(remove)
              setToday(remove)
              setUpcoming(remove)
            } else {
              // Re-classify the updated task (e.g. due_date changed)
              fetchTasks()
            }
          } else if (payload.eventType === 'DELETE') {
            const remove = (list: TaskWithLead[]) =>
              list.filter((t) => t.id !== payload.old.id)
            setOverdue(remove)
            setToday(remove)
            setUpcoming(remove)
          }
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [currentUserId, fetchTasks]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Complete a task ──────────────────────────────────────────────────────
  async function handleComplete(taskId: string, leadId: string) {
    if (completing.has(taskId)) return

    setCompleting((s) => new Set(s).add(taskId))

    // Optimistic: remove from its list immediately
    const removeTask = (list: TaskWithLead[]) => list.filter((t) => t.id !== taskId)
    setOverdue(removeTask)
    setToday(removeTask)
    setUpcoming(removeTask)

    const result = await toggleTaskCompletion(taskId, true, leadId)

    if (!result.success) {
      // Revert: client-side re-fetch — no router.refresh() needed
      await fetchTasks()
    }

    setCompleting((s) => { const n = new Set(s); n.delete(taskId); return n })
  }

  // ── Manual refresh — pure client-side, zero server invocations ─────────────
  function handleRefresh() {
    startRefresh(() => { fetchTasks() })
  }

  const totalTasks  = overdue.length + today.length + upcoming.length
  const totalUrgent = overdue.length + today.length

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-canvas" dir="rtl">
      {/* Top accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover"
      />

      <div className="relative z-10 mx-auto max-w-7xl px-6 py-8">

        {/* ── Page Header ──────────────────────────────────────────────── */}
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 ring-1 ring-primary/30">
              <CalendarCheck2 size={24} className="text-primary-ink" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">لوحة مهامي اليومية</h1>
              <p className="mt-0.5 text-xs text-zinc-500">
                {totalTasks === 0
                  ? 'لا توجد مهام معلقة — يوم رائع! 🎉'
                  : `${totalTasks} مهمة معلقة · ${totalUrgent > 0 ? `${totalUrgent} عاجلة` : 'لا توجد مهام عاجلة'}`}
              </p>
            </div>
          </div>

          {/* Refresh button */}
          <button
            type="button"
            id="refresh-tasks-btn"
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label="تحديث القائمة"
            className="flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-muted transition hover:border-line hover:text-ink disabled:pointer-events-none disabled:opacity-50"
          >
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
            تحديث
          </button>
        </header>

        {/* ── Summary Stats ─────────────────────────────────────────────── */}
        <div className="mb-8 grid grid-cols-3 gap-4">
          {[
            {
              label:    'متأخرة',
              count:    overdue.length,
              icon:     <AlertTriangle size={18} className="text-red-700" />,
              gradient: 'from-red-500/10',
              border:   'border-red-500/15',
              text:     'text-red-700',
            },
            {
              label:    'مهام اليوم',
              count:    today.length,
              icon:     <Clock size={18} className="text-primary-ink" />,
              gradient: 'from-primary/10',
              border:   'border-primary-border',
              text:     'text-primary-ink',
            },
            {
              label:    'قادمة',
              count:    upcoming.length,
              icon:     <CalendarClock size={18} className="text-muted" />,
              gradient: 'from-zinc-500/10',
              border:   'border-line',
              text:     'text-zinc-700',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className={`rounded-2xl border ${stat.border} bg-gradient-to-br ${stat.gradient} to-transparent p-5`}
            >
              <div className="mb-3 flex items-center gap-2">
                {stat.icon}
                <span className="text-xs text-muted">{stat.label}</span>
              </div>
              <p className={`text-4xl font-bold ${stat.text}`}>{stat.count}</p>
            </div>
          ))}
        </div>

        {/* ── Empty state (all done) ────────────────────────────────────── */}
        {totalTasks === 0 && (
          <div className="flex flex-col items-center justify-center gap-6 rounded-2xl border border-dashed border-line py-24 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10 ring-2 ring-emerald-500/20">
              <CheckCircle2 size={36} className="text-emerald-700" />
            </div>
            <div>
              <p className="text-xl font-bold text-ink">أحسنت! لقد أنجزت جميع مهامك 🎉</p>
              <p className="mt-2 text-sm text-zinc-500">
                لا توجد مهام معلقة. توجّه إلى صفحة العميل لإضافة مهام جديدة.
              </p>
            </div>
            <Link prefetch={false}
              href="/leads"
              className="flex items-center gap-2 rounded-xl bg-primary-solid px-6 py-3 text-sm font-bold text-white shadow-lg shadow-primary/20 transition hover:bg-primary-solid-hover"
            >
              <ClipboardList size={16} />
              عرض العملاء
            </Link>
          </div>
        )}

        {/* ── Three-Column Layout ───────────────────────────────────────── */}
        {totalTasks > 0 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

            {/* ── OVERDUE Column ── */}
            <div className="rounded-2xl border border-red-500/10 bg-red-500/[0.02] p-5">
              <SectionHeader
                icon={<AlertTriangle size={16} />}
                title="مهام متأخرة"
                count={overdue.length}
                variant="overdue"
              />
              <div className="space-y-3">
                {overdue.length === 0 ? (
                  <EmptyColumnState variant="overdue" />
                ) : (
                  overdue.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      variant="overdue"
                      onComplete={handleComplete}
                      isCompleting={completing.has(task.id)}
                    />
                  ))
                )}
              </div>
            </div>

            {/* ── TODAY Column ── */}
            <div className="rounded-2xl border border-primary-border bg-primary-soft/60 p-5">
              <SectionHeader
                icon={<Clock size={16} />}
                title="مهام اليوم"
                count={today.length}
                variant="today"
              />
              <div className="space-y-3">
                {today.length === 0 ? (
                  <EmptyColumnState variant="today" />
                ) : (
                  today.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      variant="today"
                      onComplete={handleComplete}
                      isCompleting={completing.has(task.id)}
                    />
                  ))
                )}
              </div>
            </div>

            {/* ── UPCOMING Column ── */}
            <div className="rounded-2xl border border-line bg-surface/30 p-5">
              <SectionHeader
                icon={<CalendarClock size={16} />}
                title="مهام قادمة"
                count={upcoming.length}
                variant="upcoming"
              />
              <div className="space-y-3">
                {upcoming.length === 0 ? (
                  <EmptyColumnState variant="upcoming" />
                ) : (
                  upcoming.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      variant="upcoming"
                      onComplete={handleComplete}
                      isCompleting={completing.has(task.id)}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
