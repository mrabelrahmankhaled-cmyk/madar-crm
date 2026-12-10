'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

const requestSchema = z.object({
  planId: z.enum(['starter', 'growth', 'business'], { errorMap: () => ({ message: 'اختر باقة صحيحة.' }) }),
  billingCycle: z.enum(['monthly', 'yearly'], { errorMap: () => ({ message: 'اختر مدة الاشتراك.' }) }),
  method: z.enum(['instapay', 'bank_transfer'], { errorMap: () => ({ message: 'اختر طريقة الدفع.' }) }),
  reference: z
    .string()
    .trim()
    .min(3, 'أدخل رقم مرجع التحويل (3 أحرف على الأقل).')
    .max(200, 'رقم المرجع طويل جداً.'),
  notes: z.string().trim().max(500, 'الملاحظات طويلة جداً (500 حرف كحد أقصى).').optional(),
})

export type PlanRequestInput = z.infer<typeof requestSchema>

export type PlanRequestResult =
  | { success: true }
  | { success: false; error: string; fieldErrors?: Partial<Record<keyof PlanRequestInput, string>> }

/**
 * Tenant admin files a plan change / renewal request with the transfer
 * reference. A platform admin confirms it from the super-admin panel.
 * Works while the workspace is locked (that is when it is needed most).
 */
export async function requestPlanChange(raw: PlanRequestInput): Promise<PlanRequestResult> {
  const parsed = requestSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { success: false, error: 'يرجى مراجعة البيانات المطلوبة.', fieldErrors }
  }

  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'انتهت الجلسة. سجّل الدخول مرة أخرى.' }

  const { planId, billingCycle, method, reference, notes } = parsed.data
  const { error } = await supabase.rpc('request_plan_change', {
    p_plan_id: planId,
    p_billing_cycle: billingCycle,
    p_method: method,
    p_reference: reference,
    p_notes: notes || null,
  })

  if (error) {
    console.error('[requestPlanChange]', error.message)
    if (/only the workspace admin/i.test(error.message)) {
      return { success: false, error: 'طلب الاشتراك متاح لمدير الشركة فقط.' }
    }
    if (/unknown plan/i.test(error.message)) {
      return { success: false, error: 'الباقة غير متاحة حالياً.' }
    }
    return { success: false, error: 'تعذّر إرسال الطلب. حاول مرة أخرى.' }
  }

  revalidatePath('/billing')
  revalidatePath('/locked')
  return { success: true }
}
