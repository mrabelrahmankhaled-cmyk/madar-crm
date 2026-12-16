import { createHash, timingSafeEqual } from 'crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createTenantAdminClient, listReportTenants, pruneWhatsAppStatusBuffer } from '@/lib/supabase/tenant'
import { buildDailyReport } from '@/lib/reports/daily'
import { appDateKey } from '@/lib/format/locale'

/**
 * Scheduled daily manager report (Vercel Cron, see vercel.json).
 * Vercel sends "Authorization: Bearer <CRON_SECRET>". Fails closed without it.
 * Idempotent: a workspace that already has today's scheduled report is skipped,
 * so a manual re-run or a retry never duplicates reports.
 */
/** Constant-time comparison (hash first so lengths always match). */
function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60
const TIME_BUDGET_MS = 50_000

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || !safeEqual(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const started = Date.now()
  const today = appDateKey(new Date())
  const summary = { date: today, created: 0, skipped: 0, failed: 0, remaining: 0 }

  // Housekeeping (never blocks the reports).
  try {
    const pruned = await pruneWhatsAppStatusBuffer()
    if (pruned) console.log(JSON.stringify({ scope: 'cron', event: 'wa_status_buffer_pruned', rows: pruned }))
  } catch (err) {
    console.error(JSON.stringify({ scope: 'cron', event: 'wa_status_buffer_prune_failed', error: String(err) }))
  }

  let tenants: { tenant_id: string; tenant_name: string }[]
  try {
    tenants = await listReportTenants()
  } catch (err) {
    console.error(JSON.stringify({ scope: 'cron', event: 'daily_report_list_failed', error: String(err) }))
    return NextResponse.json({ error: 'list failed' }, { status: 500 })
  }

  for (let i = 0; i < tenants.length; i++) {
    if (Date.now() - started > TIME_BUDGET_MS) { summary.remaining = tenants.length - i; break }
    const { tenant_id } = tenants[i]
    const admin = createTenantAdminClient(tenant_id) as any
    try {
      const { data: existing } = await admin.from('manager_reports').select('id')
        .eq('report_date', today).eq('source', 'scheduled').limit(1)
      if (existing?.length) { summary.skipped++; continue }

      const r = await buildDailyReport(admin, { mode: 'scheduled', tenantId: tenant_id })
      if (!r.ok) { summary.failed++; continue }
      summary.created++

      const { data: admins } = await admin.from('profiles').select('id').eq('role', 'ADMIN').eq('is_active', true)
      if (admins?.length) {
        await admin.from('notifications').insert(admins.map((a: any) => ({
          user_id: a.id,
          title: 'تقرير اليوم جاهز',
          message: 'ملخص أداء الفريق اليوم متاح الآن.',
          type: 'SYSTEM',
          link_url: '/reports/daily',
        })))
      }
    } catch (err) {
      summary.failed++
      console.error(JSON.stringify({ scope: 'cron', event: 'daily_report_failed', tenant: tenant_id, error: String((err as Error)?.message ?? err) }))
    }
  }
  console.info(JSON.stringify({ scope: 'cron', event: 'daily_report_done', ...summary, ms: Date.now() - started }))
  return NextResponse.json(summary)
}
