import { xlsxCellValue } from '@/lib/export/safeCell'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { logAuditAction } from '@/lib/utils/audit'
import { applyLeadFilters, leadSort, resolveTeamMembers, type LeadSearchParams } from '@/lib/leads/filters'
import ExcelJS from 'exceljs'
import path from 'path'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const EXPORT_PAGE_SIZE = 1000
const EXPORT_MAX_ROWS = 100_000

export async function POST(req: Request) {
  const supabase = createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  // Permission + the same visibility rules the list uses (one call).
  const { data: ctx, error: ctxError } = await (supabase.rpc as any)('get_session_context')
  if (ctxError || !ctx?.profile) {
    return new NextResponse('Forbidden', { status: 403 })
  }
  const permissions = new Set<string>(Array.isArray(ctx.permissions) ? ctx.permissions : [])
  if (!permissions.has('export_excel') && ctx.profile.role !== 'ADMIN') {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // The browser sends only the list filters (its URL params); the rows are
  // read here, through the user's RLS client, in pages — so the export is
  // complete (no 1,000-row cap) and matches exactly what the list shows.
  let searchParams: LeadSearchParams = {}
  try {
    const body = await req.json()
    const raw = body && typeof body.params === 'object' && body.params ? body.params : {}
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string' && k.length <= 80 && v.length <= 500) searchParams[k] = v
    }
  } catch {
    return new NextResponse('Invalid request body', { status: 400 })
  }

  const roleName: string = ctx.profile.dynamic_role_name || ''
  const [{ data: settingData }, teamMemberIds] = await Promise.all([
    (supabase as any).from('system_settings').select('value').eq('key', 'hide_rejected_leads').maybeSingle(),
    resolveTeamMembers(supabase, searchParams),
  ])
  const filterCtx = {
    searchParams,
    teamMemberIds,
    hideRejectedLeads: settingData?.value === true,
    isCeoOrViceCeo: roleName === 'الرئيس التنفيذي' || roleName === 'نائبة الرئيس التنفيذي',
  }
  const sort = leadSort(searchParams)

  const leads: any[] = []
  for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
    const { data, error } = await applyLeadFilters(
      supabase.from('leads').select(`
        id, lead_name, unified_phone, lead_status, lead_source,
        last_contact_date, created_at, custom_data,
        profiles!leads_owner_id_fkey(full_name)
      `),
      filterCtx,
    )
      .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
      .order('id', { ascending: true })
      .range(from, from + EXPORT_PAGE_SIZE - 1)
    if (error) {
      console.error('[export/excel] fetch failed:', error.message)
      return new NextResponse('Failed to read leads for export.', { status: 500 })
    }
    const page = (data ?? []) as any[]
    leads.push(...page)
    if (page.length < EXPORT_PAGE_SIZE) break
    if (leads.length >= EXPORT_MAX_ROWS) {
      return new NextResponse(`Too many rows to export at once (max ${EXPORT_MAX_ROWS}). Narrow the filters.`, { status: 413 })
    }
  }

  if (leads.length === 0) {
    return new NextResponse('No leads available to export.', { status: 404 })
  }

  try {
    const templatePath = path.join(process.cwd(), 'public', 'templates', 'leads_export_template.xlsx')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.readFile(templatePath)

    // Assume the first sheet is the one we want to populate
    const worksheet = workbook.worksheets[0]

    // Clear any existing data in the template from row 2 onwards
    const rowCount = worksheet.rowCount;
    for (let i = 2; i <= rowCount; i++) {
      worksheet.getRow(i).values = [];
    }

    // The template has headers on the first row. We will append data starting from row 2.
    // Columns mapping based on template:
    // 1. الموظفة المسؤولة
    // 2. اسم العميل
    // 3. هاتف
    // 4. الرقم الموحّد
    // 5. الدولة
    // 6. مصدر العميل
    // 7. اسم الحملة الإعلانية
    // 8. حالة العميل
    // 9. تاريخ آخر تواصل
    // 10. موعد المتابعة القادم
    // 11. نوع الحساب
    // 12. حالة الإيداع
    // 13. قيمة الإيداع المتوقعة
    // 14. قيمة الإيداع الفعلية
    // 15. درجة الاهتمام
    // 16. سبب الاستبعاد
    // 17. الملاحظات

    // We will use standard row insertion which keeps styles if the sheet is styled, 
    // or we can just push arrays. 
    // Using worksheet.addRow keeps the styling of the table if it's set up that way, 
    // but ExcelJS doesn't automatically copy styles from row 1 to appended rows unless specified.
    // Usually it's fine just to add rows.

    const mappedKeys = [
      'phone', 'country', 'campaign_name', 'next_follow_up', 'next_follow_up_date',
      'account_type', 'deposit_status', 'expected_deposit', 'actual_deposit',
      'interest_level', 'disqualification_reason', 'notes'
    ]

    const extraKeys = new Set<string>()
    leads.forEach(lead => {
      if (lead.custom_data) {
        Object.keys(lead.custom_data).forEach(key => {
          if (!mappedKeys.includes(key)) {
            extraKeys.add(key)
          }
        })
      }
    })
    const extraKeysArray = Array.from(extraKeys)
    let fieldMap = new Map<string, string>()

    if (extraKeysArray.length > 0) {
      const { data: systemFields } = await supabase
        .from('system_fields')
        .select('field_name, field_label')
        .in('field_name', extraKeysArray)

      fieldMap = new Map(systemFields?.map((f: any) => [f.field_name, f.field_label]) || [])

      const headerRow = worksheet.getRow(1)
      const templateStyle = headerRow.getCell(1).style // Copy style from the first column

      extraKeysArray.forEach((key, index) => {
        const colNum = 17 + index + 1
        const cell = headerRow.getCell(colNum)
        cell.value = fieldMap.get(key) || key
        cell.style = templateStyle // Apply the background color and font
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })
    }

    let rowIndex = 2;
    for (const lead of leads) {
      const ownerName = lead.profiles?.full_name || lead.owner?.full_name || 'غير محدد'
      const leadName = lead.lead_name || ''

      let phone = String(lead.custom_data?.phone || '')
      if (phone) {
        if (phone.startsWith('00')) phone = '+' + phone.substring(2)
        else if (!phone.startsWith('+')) phone = '+' + phone
        // Prepend zero-width space to force Excel to treat as text and keep the + sign
        phone = '\u200B' + phone
      }

      let unifiedPhone = String(lead.unified_phone || '')
      if (unifiedPhone) {
        if (unifiedPhone.startsWith('00')) unifiedPhone = '+' + unifiedPhone.substring(2)
        else if (!unifiedPhone.startsWith('+')) unifiedPhone = '+' + unifiedPhone
        // Prepend zero-width space to force Excel to treat as text and keep the + sign
        unifiedPhone = '\u200B' + unifiedPhone
      }

      const country = lead.custom_data?.country || ''
      const leadSource = lead.lead_source || ''
      const campaignName = lead.custom_data?.campaign_name || ''

      // Map status
      let leadStatus = lead.lead_status || ''
      const statusMapping: Record<string, string> = {
        'Closed Won': 'تم البيع',
        'Closed Lost': 'خسارة',
        'Not Interested': 'غير مهتم',
        'Rejected': 'مرفوض',
      }
      leadStatus = statusMapping[leadStatus] || leadStatus

      // Format date safely
      const formatDate = (d: string | null | undefined) => {
        if (!d) return ''
        try {
          return new Date(d).toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        } catch {
          return d
        }
      }

      const lastContactDate = formatDate(lead.last_contact_date)
      const nextFollowUp = lead.custom_data?.next_follow_up || lead.custom_data?.next_follow_up_date || ''
      const accountType = lead.custom_data?.account_type || ''
      const depositStatus = lead.custom_data?.deposit_status || ''
      const expectedDeposit = lead.custom_data?.expected_deposit || ''
      const actualDeposit = lead.custom_data?.actual_deposit || ''
      const interestLevel = lead.custom_data?.interest_level || ''
      const disqualificationReason = lead.custom_data?.disqualification_reason || ''
      const notes = lead.custom_data?.notes || ''

      const rowValues = [
        ownerName,
        leadName,
        phone,
        unifiedPhone,
        country,
        leadSource,
        campaignName,
        leadStatus,
        lastContactDate,
        nextFollowUp,
        accountType,
        depositStatus,
        expectedDeposit,
        actualDeposit,
        interestLevel,
        disqualificationReason,
        notes
      ]

      extraKeysArray.forEach(key => {
        rowValues.push(lead.custom_data?.[key] || '')
      })

      const currentRow = worksheet.getRow(rowIndex)
      // Plain values only: an object in custom_data (e.g. {formula: ...}) would
      // otherwise become a live Excel formula.
      currentRow.values = rowValues.map(xlsxCellValue);

      // Center the text in every cell of this row
      currentRow.eachCell((cell) => {
        // preserve existing style but update alignment
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });

      rowIndex++;
    }

    const buffer = await workbook.xlsx.writeBuffer()

    // Log the export action
    await logAuditAction({
      userId: user.id,
      action: 'EXPORT',
      entity: 'LEAD',
      details: { exported_rows: leads.length, format: 'excel' }
    })

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="leads_export.xlsx"',
      },
    })
  } catch (error: any) {
    console.error('Error generating Excel file:', error)
    return new NextResponse(`Error generating Excel file: ${error.message}`, { status: 500 })
  }
}
