import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import LeadProfileClient from './LeadProfileClient'
import LeadAiPanel from '@/components/ai/LeadAiPanel'
import { isAiConfigured } from '@/lib/ai/gemini'
import type { LeadInsight, AiUsageInfo } from '@/app/actions/ai'
import { getCachedSystemFields } from '@/lib/services/systemFields'
import { notFound, redirect } from 'next/navigation'
import type { SystemField, AppRole, AuditLog, LeadNote } from '@/types/database'
import type { LeadTask } from '@/app/actions/tasks'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export const dynamic = 'force-dynamic'

interface LeadProfilePageProps {
  params: {
    id: string
  }
}

export default async function LeadProfilePage({ params }: LeadProfilePageProps) {
  const supabase = createClient()

  // ── Wave 1: Auth + permissions — all fired in parallel ─────────────────────────────
  // Previously: auth.getUser + 5 sequential RPC awaits before the data Promise.all
  const [
    { data: { user } },
    { data: roleData },
    { data: hasViewFinancials },
    { data: canEdit },
    { data: canTransfer },
    { data: canManageSettings },
  ] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc('current_user_role'),
    (supabase.rpc as any)('has_permission', { req_permission: 'view_financials' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'edit_clients' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'transfer_leads' }),
    (supabase.rpc as any)('has_permission', { req_permission: 'manage_settings' }),
  ])

  if (!user) {
    redirect('/auth/login')
  }

  const userRole = (roleData || 'SALES_REP') as AppRole
  const canViewFinancials = !!hasViewFinancials

  // Audit logs: use admin client for supervisors/admins (bypass RLS)
  let auditLogsQuery = supabase
    .from('audit_logs')
    .select('*, user:profiles!user_id(full_name)')
    .eq('entity_id', params.id)
    .order('created_at', { ascending: false })

  if (userRole === 'SALES_SUPERVISOR' || userRole === 'ADMIN' || canManageSettings) {
    const adminSupabase = (await getTenantAdmin()).admin as any
    auditLogsQuery = adminSupabase
      .from('audit_logs')
      .select('*, user:profiles!user_id(full_name)')
      .eq('entity_id', params.id)
      .order('created_at', { ascending: false }) as any
  }

  // ── Wave 2: Fetch all page data concurrently ───────────────────────────────
  const [
    systemFields,
    { data: profiles },
    { data: leadData, error: leadError },
    { data: auditLogsData },
    { data: notesData, error: notesError },
    { data: tasksData, error: tasksError },
    { data: insightData },
    { data: aiUsageData },
  ] = await Promise.all([
    getCachedSystemFields('LEADS'),
    supabase.from('profiles').select('id, full_name').order('full_name', { ascending: true }),
    supabase.from('leads').select('*, owner:profiles!owner_id(full_name)').eq('id', params.id).single(),
    auditLogsQuery,
    supabase.from('lead_notes').select('*, author:profiles!created_by(full_name)').eq('lead_id', params.id).order('created_at', { ascending: false }),
    (supabase as any).from('lead_tasks').select('*').eq('lead_id', params.id).order('due_date', { ascending: true }),
    (supabase as any).from('lead_ai_insights')
      .select('id, lead_id, summary, interest, interest_reason, next_step, model, created_at, author:profiles!created_by(full_name)')
      .eq('lead_id', params.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    (supabase as any).rpc('get_my_ai_usage'),
  ])

  if (leadError || !leadData) {
    notFound()
  }
  const auditLogs = (auditLogsData || []) as AuditLog[]
  const leadNotes = (!notesError && notesData) ? (notesData as unknown as LeadNote[]) : []
  const leadTasks = (!tasksError && tasksData) ? (tasksData as LeadTask[]) : []

  const aiUsageRow = Array.isArray(aiUsageData) ? aiUsageData[0] : aiUsageData
  const aiUsage: AiUsageInfo | null = aiUsageRow
    ? { used: Number(aiUsageRow.used) || 0, limit: aiUsageRow.monthly_limit == null ? null : Number(aiUsageRow.monthly_limit) }
    : null

  return (
    <Suspense fallback={
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent"></div>
      </div>
    }>
      <LeadProfileClient
        lead={leadData as unknown as any}
        systemFields={systemFields}
        userRole={userRole}
        profiles={profiles || []}
        auditLogs={auditLogs}
        leadNotes={leadNotes}
        currentUserId={user.id}
        initialTasks={leadTasks}
        canViewFinancials={canViewFinancials}
        canEdit={!!canEdit}
        canTransfer={!!canTransfer}
        aiSlot={
          <LeadAiPanel
            leadId={params.id}
            phone={(leadData as any).unified_phone ?? ''}
            enabled={isAiConfigured() && aiUsage?.limit !== 0}
            initialInsight={(insightData as LeadInsight | null) ?? null}
            initialUsage={aiUsage}
          />
        }
      />
    </Suspense>
  )
}
