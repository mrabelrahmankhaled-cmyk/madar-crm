import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { format } from 'date-fns'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export async function GET() {
  const supabase = createClient()

  // 1. Authenticate user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // 2. Check Permission
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'manage_settings' })
  if (!hasPerm) {
    return NextResponse.json({ error: 'Forbidden. Admin access required.' }, { status: 403 })
  }

  // 3. Create Admin Client to bypass RLS
  const adminClient = (await getTenantAdmin()).admin as any

  try {
    // 4. Fetch all data in parallel
    const [profilesRes, leadsRes, auditLogsRes] = await Promise.all([
      adminClient.from('profiles').select('*'),
      adminClient.from('leads').select('*'),
      adminClient.from('audit_logs').select('*'),
    ])

    if (profilesRes.error) throw new Error(profilesRes.error.message)
    if (leadsRes.error) throw new Error(leadsRes.error.message)
    if (auditLogsRes.error) throw new Error(auditLogsRes.error.message)

    // 5. Construct Payload
    const backupData = {
      timestamp: new Date().toISOString(),
      database: {
        profiles: profilesRes.data,
        leads: leadsRes.data,
        audit_logs: auditLogsRes.data,
      },
    }

    // 6. Return as downloadable JSON file
    const dateStr = format(new Date(), 'yyyy-MM-dd')
    const filename = `crm_full_backup_${dateStr}.json`

    return new NextResponse(JSON.stringify(backupData, null, 2), {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error: any) {
    console.error('Backup generation error:', error)
    return NextResponse.json(
      { error: 'Failed to generate backup.', details: error.message },
      { status: 500 }
    )
  }
}
