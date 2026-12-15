import { canManageSettings } from '@/lib/auth/canManageSettings'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { format } from 'date-fns'
import { getTenantAdmin } from '@/lib/supabase/tenant'

/**
 * Full JSON backup of the workspace, streamed.
 *
 * Every table is read in pages of PAGE_SIZE rows with keyset pagination on
 * `id` (no OFFSET, stable while rows are added), and each page is written to
 * the response as soon as it arrives, so the backup is complete regardless of
 * the API's row limit (1,000 per request) and memory stays flat.
 *
 * Output (same shape as before, plus a final completeness flag):
 *   { "timestamp": "...", "database": { "profiles": [...], "leads": [...],
 *     "audit_logs": [...] }, "row_counts": {...}, "complete": true }
 * If a read fails mid-way the JSON is still closed properly and ends with
 * "complete": false and an "error" message, so a partial file is never
 * mistaken for a full backup.
 */
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

const PAGE_SIZE = 1000
const TABLES = ['profiles', 'leads', 'audit_logs'] as const

export async function GET() {
  const supabase = createClient()

  // 1. Authenticate user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 2. Check Permission
  if (!(await canManageSettings(supabase))) {
    return NextResponse.json({ error: 'Forbidden. Admin access required.' }, { status: 403 })
  }

  // 3. Service-role client locked to the caller's workspace
  const adminClient = (await getTenantAdmin()).admin as any

  const encoder = new TextEncoder()
  const rowCounts: Record<string, number> = {}

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => controller.enqueue(encoder.encode(s))
      let openArray = false
      try {
        write(`{"timestamp":${JSON.stringify(new Date().toISOString())},"database":{`)

        for (let t = 0; t < TABLES.length; t++) {
          const table = TABLES[t]
          write(`${t > 0 ? ',' : ''}${JSON.stringify(table)}:[`)
          openArray = true
          let lastId: string | null = null
          let count = 0

          // eslint-disable-next-line no-constant-condition
          while (true) {
            let q = adminClient.from(table).select('*').order('id', { ascending: true }).limit(PAGE_SIZE)
            if (lastId) q = q.gt('id', lastId)
            const { data, error } = await q
            if (error) throw new Error(`${table}: ${error.message}`)
            const rows = (data ?? []) as Array<Record<string, unknown>>
            for (const row of rows) {
              write(`${count > 0 ? ',' : ''}${JSON.stringify(row)}`)
              count++
            }
            if (rows.length < PAGE_SIZE) break
            lastId = String(rows[rows.length - 1].id)
          }

          write(']')
          openArray = false
          rowCounts[table] = count
        }

        write(`},"row_counts":${JSON.stringify(rowCounts)},"complete":true}`)
      } catch (err: any) {
        console.error('Backup generation error:', err)
        // Close whatever is open so the file stays valid JSON, and flag it.
        write(`${openArray ? ']' : ''}},"row_counts":${JSON.stringify(rowCounts)},"complete":false,"error":${JSON.stringify(String(err?.message ?? err))}}`)
      } finally {
        controller.close()
      }
    },
  })

  const filename = `crm_full_backup_${format(new Date(), 'yyyy-MM-dd')}.json`
  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
