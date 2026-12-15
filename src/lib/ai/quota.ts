// Server-only helpers shared by AI server actions.
import { AiBlockedError, AiConfigError } from '@/lib/ai/gemini'

export interface AiUsageInfo {
  used: number
  limit: number | null
}

export type ReserveResult =
  | { ok: true; usage: AiUsageInfo }
  | { ok: false; error: string; code: 'QUOTA' | 'DISABLED' }

/** Reserve one AI request for the signed-in user's workspace. */
export async function reserveAiRequest(supabase: any): Promise<ReserveResult> {
  const { data, error } = await supabase.rpc('ai_consume')
  const row = Array.isArray(data) ? data[0] : data
  if (error || !row) return { ok: false, code: 'DISABLED', error: 'تعذّر التحقق من رصيد الذكاء الاصطناعي. حاول مرة أخرى.' }
  const usage = { used: Number(row.used) || 0, limit: row.monthly_limit == null ? null : Number(row.monthly_limit) }
  if (!row.allowed) {
    return usage.limit === 0
      ? { ok: false, code: 'DISABLED', error: 'ميزات الذكاء الاصطناعي غير متاحة في باقتك الحالية.' }
      : { ok: false, code: 'QUOTA', error: `استهلكت رصيد الذكاء الاصطناعي لهذا الشهر (${usage.limit} طلب). رقِّ الباقة أو انتظر بداية الشهر القادم.` }
  }
  return { ok: true, usage }
}

export async function refundAiRequest(supabase: any) {
  await supabase.rpc('ai_refund')
}

export async function recordAiTokens(supabase: any, promptTokens: number, outputTokens: number) {
  await supabase.rpc('ai_record_tokens', { p_prompt: promptTokens, p_output: outputTokens })
}

export function aiFailure(err: unknown): { success: false; error: string; code: 'UNAVAILABLE' | 'BLOCKED' | 'AUTH' } {
  if (err instanceof AiBlockedError) {
    return { success: false, code: 'BLOCKED', error: 'رفض نموذج الذكاء الاصطناعي معالجة هذا المحتوى.' }
  }
  if (err instanceof AiConfigError) {
    return { success: false, code: 'AUTH', error: 'إعدادات الذكاء الاصطناعي غير صحيحة. تواصل مع الدعم.' }
  }
  return { success: false, code: 'UNAVAILABLE', error: 'خدمة الذكاء الاصطناعي مشغولة حالياً. حاول مرة أخرى بعد قليل.' }
}
