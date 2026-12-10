import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AgentDailyClient from './AgentDailyClient'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export const metadata = {
  title: 'تفاصيل عمل الموظف اليوم',
  description: 'تفاصيل العمل اليومي للموظف المحدد',
}

export default async function AgentDailyPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id: agentId } = await params

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: myProfile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  const role = (myProfile as any)?.role || 'SALES_REP'
  
  if (role === 'SALES_REP' && user.id !== agentId) {
    redirect('/reports')
  }

  const adminSupabase = (await getTenantAdmin()).admin as any

  // Get agent profile
  const { data: agentProfile } = await adminSupabase
    .from('profiles')
    .select('full_name')
    .eq('id', agentId)
    .single()

  const agentName = (agentProfile as any)?.full_name || 'موظف غير معروف'

  // Build today's date range
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayISO = today.toISOString()

  // Fetch interactions (audit_logs)
  const { data: logs } = await adminSupabase
    .from('audit_logs')
    .select('*')
    .eq('user_id', agentId)
    .gte('created_at', todayISO)
    .order('created_at', { ascending: false })

  // Fetch call logs
  const { data: calls } = await adminSupabase
    .from('call_logs')
    .select('*')
    .eq('called_by', agentId)
    .gte('called_at', todayISO)
    .order('called_at', { ascending: false })

  // Collect all unique lead IDs
  const leadIds = new Set<string>()
  logs?.forEach((l: any) => { if (l.entity_id) leadIds.add(l.entity_id) })
  calls?.forEach((c: any) => { if (c.lead_id) leadIds.add(c.lead_id) })

  // Fetch leads details
  let leadsMap: Record<string, any> = {}
  if (leadIds.size > 0) {
    const { data: leadsInfo } = await adminSupabase
      .from('leads')
      .select('id, lead_name, unified_phone, lead_status, owner_id')
      .in('id', Array.from(leadIds))

    leadsInfo?.forEach((l: any) => {
      leadsMap[l.id] = l
    })
  }

  // Combine interactions
  const interactions: any[] = []
  
  logs?.forEach((l: any) => {
    const lead = leadsMap[l.entity_id]
    if (lead) {
      let actionLabel = l.action
      if (l.action === 'CREATE') actionLabel = 'إنشاء العميل'
      if (l.action === 'UPDATE') actionLabel = 'تحديث بيانات/حالة العميل'
      if (l.action === 'DELETE') actionLabel = 'حذف العميل'
      
      let detailsString = l.details?.message || ''
      if (!detailsString && l.details) {
        try {
          const oldDataRaw = l.details.old
          const newDataRaw = l.details.new
          const oldData = (typeof oldDataRaw === 'string' ? JSON.parse(oldDataRaw) : oldDataRaw) || {}
          const newData = (typeof newDataRaw === 'string' ? JSON.parse(newDataRaw) : newDataRaw) || {}
          
          const oldFlat = { ...(oldData.custom_data || {}), ...oldData }
          const newFlat = { ...(newData.custom_data || {}), ...newData }
          delete oldFlat.custom_data; delete newFlat.custom_data
          delete oldFlat.updated_at;  delete newFlat.updated_at
          
          const isOwnerAction = l.user_id === lead.owner_id
          const changes = Object.keys(newFlat).filter((key) => {
             if (oldFlat[key] === newFlat[key]) return false
             if (key === 'id' || key === 'deleted_at') return false
             if (key === 'is_read') return isOwnerAction
             return true
          })
          
          if (l.action === 'UPDATE' && changes.length === 0 && !l.details?.message) {
            // Skip this interaction entirely since it's an empty update or just an is_read change
            return
          }
          
          if (changes.length > 0) {
            const changeList = changes.map(k => {
               const label = k === 'lead_status' ? 'الحالة' 
                 : k === 'lead_name' ? 'الاسم' 
                 : k === 'unified_phone' ? 'الهاتف'
                 : k === 'lead_source' ? 'المصدر'
                 : k === 'owner_id' ? 'المسؤول'
                 : k === 'last_contact_date' ? 'تاريخ التواصل'
                 : k === 'is_read' ? 'حالة القراءة'
                 : k === 'interest' ? 'الاهتمام'
                 : k === 'account_type' ? 'نوع الحساب'
                 : k === 'notes' ? 'الملاحظات'
                 : k;

               let fromVal = String(oldFlat[k] || '—').trim()
               let toVal = String(newFlat[k] || '—').trim()
               
               // Translate booleans
               if (fromVal === 'true') fromVal = 'مقروء'
               if (fromVal === 'false') fromVal = 'غير مقروء'
               if (toVal === 'true') toVal = 'مقروء'
               if (toVal === 'false') toVal = 'غير مقروء'

               return `${label} (${fromVal} ← ${toVal})`
            })
            detailsString = changeList.join(' ، ')
          } else {
            detailsString = l.action === 'CREATE' ? 'تم إضافة العميل' : 'تحديث النظام'
          }
        } catch (e) {
          detailsString = 'تحديث النظام'
        }
      }

      if (l.action === 'UPDATE' && !detailsString) return // Also skip if somehow detailsString is still empty


      interactions.push({
        id: l.id,
        type: 'audit',
        lead_id: lead.id,
        lead_name: lead.lead_name,
        unified_phone: lead.unified_phone,
        lead_status: lead.lead_status,
        timestamp: l.created_at,
        action: actionLabel,
        details: detailsString
      })
    }
  })

  calls?.forEach((c: any) => {
    const lead = leadsMap[c.lead_id] || { id: c.lead_id, lead_name: c.lead_name || 'عميل', unified_phone: 'غير متوفر', lead_status: 'غير متوفر' }
    interactions.push({
      id: c.id,
      type: 'call',
      lead_id: lead.id,
      lead_name: lead.lead_name,
      unified_phone: lead.unified_phone,
      lead_status: lead.lead_status,
      timestamp: c.called_at,
      action: 'مكالمة هاتفية',
      details: `النتيجة: ${c.call_result} ${c.notes ? ' - ' + c.notes : ''}`
    })
  })

  interactions.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

  return (
    <AgentDailyClient 
      agentName={agentName}
      agentId={agentId}
      interactions={interactions}
    />
  )
}
