import { createClient } from '@/lib/supabase/server'
import { createGroq } from '@ai-sdk/groq'
import { streamText, tool } from 'ai'
import { z } from 'zod'

export const maxDuration = 60

const groq = createGroq({
  apiKey: process.env.GROQ_API_KEY || '',
})

export async function POST(req: Request) {
  if (!process.env.GROQ_API_KEY) {
    return new Response(
      JSON.stringify({ error: 'GROQ_API_KEY is missing. Please add it to .env.local.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    )
  }

  // Signed-in users only. All tool queries run through the user's own
  // RLS-enforced client, so the assistant sees exactly what the user may see
  // (their tenant, their scope) and nothing more.
  const userClient = createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    const { messages } = await req.json()
    // Truncate history to avoid token limits on long conversations
    const recentMessages = messages.slice(-15)

    const result = await streamText({
      model: groq('llama-3.3-70b-versatile') as any,
      maxSteps: 5,
      system: `أنت مساعد ذكي ومدير بيانات لنظام CRM. خريطة قاعدة البيانات كالتالي:
profiles: يحتوي على id, full_name, role, is_active.
leads: يحتوي على id, lead_name, unified_phone, lead_status, owner_id (مربوط بـ profiles), created_at, custom_data (حقول إضافية بصيغة JSON).
lead_tasks: يحتوي على id, lead_id, owner_id, title, is_completed, created_at.
audit_logs: يحتوي على id, action, entity, details, created_at.

تعليمات هامة جداً:
- أجب بشكل طبيعي وودي.
- للإجابة عن الإحصائيات (كم عدد كذا)، استخدم أداة get_database_statistics.
- إذا كان السؤال عن إحصائيات تخص موظف معين (مثل: مبيعات أحمد، عملاء ماهر)، مرر اسم الموظف في بارامتر profileName داخل الأداة وسيقوم النظام تلقائياً بجلب رقمه.
- إذا كان السؤال عن الإحصائيات مجمعة حسب حالة معينة (مثل: إيه حالتهم؟ تقسيم العملاء؟)، استخدم بارامتر groupBy بقيمة (مثل: lead_status) مع نفس الأداة.
- استخدم dynamic_database_query فقط إذا طلب المستخدم تفاصيل أو أسماء بيانات معينة (وليس إحصائيات).`,
      messages: recentMessages,
      tools: {
        dynamic_database_query: tool({
          description: 'Query the Supabase database dynamically for CRM entities (e.g. getting details of specific leads).',
          parameters: z.object({
            table: z.enum(['profiles', 'leads', 'lead_tasks', 'audit_logs', 'lead_notes']).describe('The table to query'),
            select: z.string().default('*').describe('Columns to select (e.g., "id, lead_name" or "*")'),
            filters: z.array(
              z.object({
                column: z.string(),
                operator: z.enum(['eq', 'gt', 'lt', 'gte', 'lte', 'ilike', 'neq']),
                value: z.any()
              })
            ).optional().describe('Filters to apply to the query'),
            limit: z.number().max(10).default(5).describe('Maximum number of rows to return to avoid token limits'),
          }),
          execute: async ({ table, select, filters, limit }) => {
            const supabase = userClient as any

            let query = supabase.from(table).select(select)

            if (filters && filters.length > 0) {
              for (const filter of filters) {
                if (filter.operator === 'eq') query = query.eq(filter.column, filter.value)
                else if (filter.operator === 'ilike') query = query.ilike(filter.column, filter.value)
              }
            }
            query = query.limit(limit)

            const { data, error } = await query
            if (error) return { error: error.message }
            return { data }
          },
        }),
        get_database_statistics: tool({
          description: 'Get exact row count statistics from the Supabase database. Use this to answer questions like "how many leads...". You can pass a profileName to filter by a specific employee. You can also pass a groupBy column to get grouped counts.',
          parameters: z.object({
            table: z.enum(['profiles', 'leads', 'lead_tasks', 'audit_logs']).describe('The table to count rows from'),
            filterColumn: z.string().optional().describe('Optional column name to filter by (e.g., lead_status)'),
            filterValue: z.string().optional().describe('Optional value to filter the column by. Exact match (eq).'),
            profileName: z.string().optional().describe('If you want to filter by an employee/owner, pass their name here. Do NOT pass UUIDs.'),
            groupBy: z.string().optional().describe('Optional column to group the counts by (e.g., lead_status). If provided, returns a list of counts per group.')
          }),
          execute: async ({ table, filterColumn, filterValue, profileName, groupBy }) => {
            const supabase = userClient as any

            let ownerIdFilter = undefined;
            if (profileName) {
              const { data: profiles } = await supabase
                .from('profiles')
                .select('id')
                .ilike('full_name', `%${profileName}%`)
                .limit(1)
              
              if (profiles && profiles.length > 0) {
                ownerIdFilter = profiles[0].id
              } else {
                return { count: 0, note: `لم يتم العثور على موظف باسم يشبه ${profileName}` }
              }
            }

            if (groupBy) {
              let query = supabase.from(table).select(groupBy)
              if (ownerIdFilter) query = query.eq('owner_id', ownerIdFilter)
              if (filterColumn && filterValue) query = query.eq(filterColumn, filterValue)
              
              const { data, error } = await query
              if (error) return { error: error.message }
              
              const counts: Record<string, number> = {}
              data.forEach((row: any) => {
                const val = String(row[groupBy as keyof typeof row] || 'غير محدد')
                counts[val] = (counts[val] || 0) + 1
              })
              
              return { grouped_counts: counts }
            } else {
              let query = supabase.from(table).select('*', { count: 'exact', head: true })
              if (ownerIdFilter) query = query.eq('owner_id', ownerIdFilter)
              if (filterColumn && filterValue) query = query.eq(filterColumn, filterValue)

              const { count, error } = await query
              if (error) return { error: error.message }
              return { count }
            }
          },
        }),
        update_lead_status: tool({
          description: 'Update the status of a specific CRM lead',
          parameters: z.object({ 
            leadId: z.string().describe('The UUID of the lead to update'),
            newStatus: z.string().describe('The new status to apply to the lead')
          })
        }),
      },
    })

    return result.toDataStreamResponse()
  } catch (err: any) {
    console.error('Chat API Error:', err)
    return new Response(err.message || 'Internal Server Error', { status: 500 })
  }
}
