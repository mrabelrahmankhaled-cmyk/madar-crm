import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import type { AppRole } from '@/types/database'
import TasksDashboardClient from './TasksDashboardClient'
import type { TaskWithLead } from './TasksDashboardClient'

export const metadata = {
  title: 'مهامي اليومية',
  description: 'إدارة مهامك اليومية ومتابعاتك مع العملاء.',
}

export const dynamic = 'force-dynamic'

// ─────────────────────────────────────────────────────────────────────────────
//  Grouping helpers
// ─────────────────────────────────────────────────────────────────────────────

function classifyTasks(tasks: TaskWithLead[]): {
  overdue:  TaskWithLead[]
  today:    TaskWithLead[]
  upcoming: TaskWithLead[]
} {
  const now   = new Date()
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const end   = new Date(now)
  end.setHours(23, 59, 59, 999)

  const overdue:  TaskWithLead[] = []
  const today:    TaskWithLead[] = []
  const upcoming: TaskWithLead[] = []

  for (const t of tasks) {
    const due = new Date(t.due_date)
    if (due < start)     overdue.push(t)
    else if (due <= end) today.push(t)
    else                 upcoming.push(t)
  }

  // Sort overdue: most overdue first (oldest due date)
  overdue.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
  // Sort today: earliest first
  today.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
  // Sort upcoming: soonest first
  upcoming.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())

  return { overdue, today, upcoming }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Server Component
// ─────────────────────────────────────────────────────────────────────────────

export default async function TasksPage() {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Resolve user role
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single<{ role: AppRole }>()

  const userRole = profile?.role ?? 'SALES_REP'

  // ── Fetch incomplete tasks with lead data joined ───────────────────────────
  // The JOIN brings lead_name, unified_phone, lead_status, and lead_id
  // so each task card can show who to call and link to the lead profile.
  let rawTasks: TaskWithLead[] = []

  try {
    const { data, error } = await (supabase as any)
      .from('lead_tasks')
      .select(`
        id,
        lead_id,
        owner_id,
        title,
        due_date,
        is_completed,
        created_at,
        lead:leads!lead_id (
          id,
          lead_name,
          unified_phone,
          lead_status
        )
      `)
      .eq('owner_id', user.id)
      .eq('is_completed', false)
      .order('due_date', { ascending: true })

    if (!error && data) {
      rawTasks = data as TaskWithLead[]
    } else if (error) {
      console.error('[TasksPage] fetch error:', error.message)
    }
  } catch (err) {
    console.warn('[TasksPage] lead_tasks table may not exist yet.', err)
  }

  // ── Classify into groups ──────────────────────────────────────────────────
  const { overdue, today, upcoming } = classifyTasks(rawTasks)

  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      }
    >
      <TasksDashboardClient
        overdueTasks={overdue}
        todayTasks={today}
        upcomingTasks={upcoming}
        userRole={userRole}
        currentUserId={user.id}
      />
    </Suspense>
  )
}
