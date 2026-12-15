// Server-only: build and store a daily manager report for one workspace.
import { isAiConfigured } from '@/lib/ai/gemini'
import { narrateDailyReport, snapshotHasActivity } from '@/lib/ai/manager'
import { appDateKey } from '@/lib/format/locale'
import { resolvePeriod } from '@/lib/reports/periods'

export const NO_ACTIVITY_TEXT = 'لم يُسجَّل أي نشاط للفريق في هذا اليوم (لا مكالمات ولا ملاحظات ولا تغييرات حالة). راجع قائمة "عملاء دون متابعة" أدناه.'

export interface StoredReport { id: string; report_date: string }

/**
 * @param client   a client acting for this workspace: the signed-in admin's
 *                 RLS client (manual) or createTenantAdminClient(tenantId) (scheduled)
 * @param mode     'manual' uses the caller's scope and quota RPCs;
 *                 'scheduled' uses the service-role variants
 */
export async function buildDailyReport(
  client: any,
  opts: { mode: 'manual' | 'scheduled'; tenantId?: string; userId?: string; now?: Date },
): Promise<{ ok: true; report: StoredReport } | { ok: false; error: string }> {
  const now = opts.now ?? new Date()
  const period = resolvePeriod('today', now)
  const reportDate = appDateKey(now)

  const snap = opts.mode === 'scheduled'
    ? await client.rpc('mgr_daily_snapshot_service', { p_tenant: opts.tenantId, p_from: period.from.toISOString(), p_to: period.to.toISOString() })
    : await client.rpc('mgr_daily_snapshot', { p_from: period.from.toISOString(), p_to: period.to.toISOString() })
  if (snap.error || !snap.data) return { ok: false, error: 'تعذّر تجميع بيانات التقرير.' }
  const snapshot = snap.data

  let narrative: string | null = null
  let model: string | null = null
  if (!snapshotHasActivity(snapshot)) {
    narrative = NO_ACTIVITY_TEXT
  } else if (isAiConfigured()) {
    const q = opts.mode === 'scheduled'
      ? await client.rpc('ai_consume_for_tenant', { p_tenant: opts.tenantId })
      : await client.rpc('ai_consume')
    const row = Array.isArray(q.data) ? q.data[0] : q.data
    if (!q.error && row?.allowed) {
      try {
        const r = await narrateDailyReport(snapshot, period.range)
        narrative = r.text
        model = r.model
        if (opts.mode === 'manual') {
          await client.rpc('ai_record_tokens', { p_prompt: r.usage?.promptTokens ?? 0, p_output: r.usage?.outputTokens ?? 0 })
        }
      } catch (err) {
        console.error(JSON.stringify({ scope: 'ai', event: 'daily_report_ai_failed', tenant: opts.tenantId, error: String((err as Error)?.message ?? err) }))
        if (opts.mode === 'manual') await client.rpc('ai_refund')
      }
    }
  }

  const { data, error } = await client.from('manager_reports').insert({
    ...(opts.mode === 'scheduled' ? { tenant_id: opts.tenantId } : {}),
    report_date: reportDate,
    period_from: period.from.toISOString(),
    period_to: period.to.toISOString(),
    snapshot,
    narrative,
    model,
    source: opts.mode,
    generated_by: opts.mode === 'manual' ? opts.userId : null,
  }).select('id, report_date').single()
  if (error || !data) return { ok: false, error: 'تعذّر حفظ التقرير.' }
  return { ok: true, report: data as StoredReport }
}
