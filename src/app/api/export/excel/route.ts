import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { logAuditAction } from '@/lib/utils/audit'
import ExcelJS from 'exceljs'
import path from 'path'

export async function POST(req: Request) {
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

  let leads: any[] = []
  try {
    const body = await req.json()
    leads = body.leads || []
  } catch (err) {
    return new NextResponse('Invalid request body', { status: 400 })
  }

  if (!leads || leads.length === 0) {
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
      currentRow.values = rowValues;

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
