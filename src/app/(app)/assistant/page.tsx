import { redirect } from 'next/navigation'
import { Sparkles } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { isAiConfigured } from '@/lib/ai/gemini'
import AssistantClient from './AssistantClient'

export const metadata = { title: 'اسأل مدار' }
export const dynamic = 'force-dynamic'

export default async function AssistantPage() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: employees, error }, { data: usageData }] = await Promise.all([
    supabase.rpc('mgr_scope_employees'),
    supabase.rpc('get_my_ai_usage'),
  ])

  if (error) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center" dir="rtl">
        <Sparkles size={32} className="mx-auto mb-3 text-zinc-500" />
        <h1 className="mb-2 text-xl font-bold text-ink">اسأل مدار</h1>
        <p className="text-muted">مساعد المدير متاح للمديرين والمشرفين الذين يملكون صلاحية عرض التقارير.</p>
      </div>
    )
  }

  const row = Array.isArray(usageData) ? usageData[0] : usageData
  const usage = row ? { used: Number(row.used) || 0, limit: row.monthly_limit == null ? null : Number(row.monthly_limit) } : null
  const names: string[] = (employees ?? []).map((e: any) => e.full_name).filter(Boolean)

  return (
    <AssistantClient
      enabled={isAiConfigured() && usage?.limit !== 0}
      initialUsage={usage}
      employeeCount={names.length}
      sampleEmployee={names.find((n) => n !== undefined) ?? null}
    />
  )
}
