import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { logAuditAction } from '@/lib/utils/audit'
import { csvField } from '@/lib/export/safeCell'

export async function GET() {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  // Same permission the leads page uses for the export button.
  const [{ data: canExport }, { data: role }] = await Promise.all([
    (supabase.rpc as any)('has_permission', { req_permission: 'export_excel' }),
    (supabase.rpc as any)('current_user_role'),
  ])
  if (!canExport && role !== 'ADMIN') {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // Fetch leads. RLS will automatically apply and filter what the user can see!
  const { data: leads, error } = await (supabase
    .from('leads')
    .select('id, lead_name, unified_phone, lead_status, created_at') as any)

  if (error) {
    return new NextResponse(`Database error: ${error.message}`, { status: 500 })
  }

  if (!leads || leads.length === 0) {
    return new NextResponse('No leads available to export.', { status: 404 })
  }

  // Build CSV
  const header = ['ID', 'الاسم', 'رقم الهاتف', 'الحالة', 'تاريخ الإنشاء'].join(',')
  const rows = leads.map((lead: any) => {
    // csvField: quotes the value and neutralizes spreadsheet formulas (=, +, -, @)
    return [
      lead.id,
      csvField(lead.lead_name),
      csvField(lead.unified_phone),
      csvField(lead.lead_status),
      csvField(lead.created_at),
    ].join(',')
  })

  // Add UTF-8 BOM (\uFEFF) for Arabic Excel compatibility
  const csvContent = '\uFEFF' + [header, ...rows].join('\n')

  // Log the export action
  await logAuditAction({
    userId: user.id,
    action: 'EXPORT',
    entity: 'LEAD',
    details: { exported_rows: leads.length }
  })

  // Return CSV Response
  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="leads_export.csv"',
    },
  })
}
