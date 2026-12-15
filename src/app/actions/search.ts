'use server'

import { createClient } from '@/lib/supabase/server'
import { buildLeadSearchOrFilter, containsPattern } from '@/lib/search/leadSearch'
export type SearchResultItem = {
  type: 'lead' | 'task'
  id: string
  title: string
  subtitle: string
}

export async function globalSearch(query: string): Promise<SearchResultItem[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !query.trim()) return []

  const leadFilter = buildLeadSearchOrFilter(query)
  const taskPattern = containsPattern(query)
  if (!leadFilter && !taskPattern) return []

  // Fetch leads
  // Using ilike on lead_name and unified_phone
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: leads } = leadFilter
    ? await (supabase.from('leads') as any)
        .select('id, lead_name, unified_phone')
        .is('deleted_at', null)
        .or(leadFilter)
        .limit(5)
    : { data: [] }

  // Fetch tasks
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: tasks } = taskPattern
    ? await (supabase.from('lead_tasks') as any)
        .select('id, title, lead_id, leads(lead_name)')
        .ilike('title', taskPattern)
        .limit(5)
    : { data: [] }

  const results: SearchResultItem[] = []

  if (leads) {
    for (const lead of leads) {
      results.push({
        type: 'lead',
        id: lead.id,
        title: lead.lead_name,
        subtitle: lead.unified_phone || 'لا يوجد هاتف',
      })
    }
  }

  if (tasks) {
    for (const task of tasks) {
      // safely extract the joined lead name
      let leadName = 'غير محدد'
      if (task.leads) {
        if (Array.isArray(task.leads)) {
           leadName = task.leads[0]?.lead_name || 'غير محدد'
        } else {
           leadName = (task.leads as any).lead_name || 'غير محدد'
        }
      }
      
      results.push({
        type: 'task',
        id: task.lead_id, // Route to the associated lead profile
        title: task.title,
        subtitle: `مهمة لعميل: ${leadName}`,
      })
    }
  }

  return results
}
