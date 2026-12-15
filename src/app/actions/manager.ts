'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { isAiConfigured } from '@/lib/ai/gemini'
import { aiFailure, recordAiTokens, refundAiRequest, reserveAiRequest, type AiUsageInfo } from '@/lib/ai/quota'
import { answerQuestion, executePlan, planQuestion, type ChatTurn, type Employee, type StepResult } from '@/lib/ai/manager'
import { buildDailyReport } from '@/lib/reports/daily'

export type AskResult =
  | { success: true; answer: string; results: StepResult[]; usage: AiUsageInfo }
  | { success: false; error: string; code?: string }

const AskInput = z.object({
  question: z.string().trim().min(2).max(500),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(12).default([]),
})

export async function askManagerAssistant(input: { question: string; history?: ChatTurn[] }): Promise<AskResult> {
  const parsed = AskInput.safeParse(input)
  if (!parsed.success) return { success: false, error: 'اكتب سؤالاً واضحاً (500 حرف كحد أقصى).' }
  const { question, history } = parsed.data
  if (!isAiConfigured()) return { success: false, code: 'DISABLED', error: 'ميزات الذكاء الاصطناعي غير مفعّلة حالياً.' }

  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'انتهت الجلسة. سجّل الدخول مرة أخرى.' }

  const [emp, st] = await Promise.all([supabase.rpc('mgr_scope_employees'), supabase.rpc('mgr_lead_statuses')])
  if (emp.error) return { success: false, code: 'FORBIDDEN', error: 'مساعد المدير متاح للمديرين والمشرفين فقط.' }
  const employees = (emp.data ?? []) as Employee[]
  const statuses = ((st.data ?? []) as string[]).slice(0, 60)

  const quota = await reserveAiRequest(supabase)
  if (!quota.ok) return { success: false, error: quota.error, code: quota.code }

  let promptTokens = 0
  let outputTokens = 0
  try {
    const { plan, usage } = await planQuestion(question, history, employees, statuses)
    promptTokens += usage.promptTokens; outputTokens += usage.outputTokens
    if (plan.steps.length === 0) {
      await recordAiTokens(supabase, promptTokens, outputTokens)
      return {
        success: true,
        answer: plan.clarification || 'يمكنني الإجابة عن أسئلة تخص نشاط الموظفين وتغييرات حالات العملاء والعملاء دون متابعة وتوزيع العملاء.',
        results: [], usage: quota.usage,
      }
    }
    const results = await executePlan(supabase, plan, employees)
    try {
      const answer = await answerQuestion(question, history, results)
      promptTokens += answer.usage.promptTokens; outputTokens += answer.usage.outputTokens
      await recordAiTokens(supabase, promptTokens, outputTokens)
      return { success: true, answer: answer.text, results, usage: quota.usage }
    } catch {
      // The numbers are still valid: show them without the written summary.
      await recordAiTokens(supabase, promptTokens, outputTokens)
      return { success: true, answer: 'تعذّرت صياغة الإجابة حالياً، وهذه هي البيانات المطلوبة:', results, usage: quota.usage }
    }
  } catch (err) {
    await refundAiRequest(supabase)
    if (err instanceof SyntaxError || err instanceof z.ZodError) {
      return { success: false, code: 'UNAVAILABLE', error: 'لم أفهم السؤال بما يكفي. أعد صياغته من فضلك.' }
    }
    return aiFailure(err)
  }
}

export async function generateDailyReportNow(): Promise<{ success: true; id: string } | { success: false; error: string }> {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'انتهت الجلسة. سجّل الدخول مرة أخرى.' }
  const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (me?.role !== 'ADMIN') return { success: false, error: 'التقرير اليومي متاح لمدير الشركة فقط.' }

  const r = await buildDailyReport(supabase, { mode: 'manual', userId: user.id })
  if (!r.ok) return { success: false, error: r.error }
  revalidatePath('/reports/daily')
  return { success: true, id: r.report.id }
}
