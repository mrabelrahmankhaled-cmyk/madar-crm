'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export type CallResult = 'ANSWERED' | 'NO_ANSWER' | 'BUSY'

export interface LogCallInput {
  lead_id: string
  lead_name: string
  call_result: CallResult
  notes?: string
}

export type ActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

// ─────────────────────────────────────────────────────────────────────────────
//  Log a call
// ─────────────────────────────────────────────────────────────────────────────
export async function logCall(input: LogCallInput): Promise<ActionResult> {
  const supabase = createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }
  }

  const { error } = await (supabase as any).from('call_logs').insert({
    lead_id:     input.lead_id,
    lead_name:   input.lead_name,
    called_by:   user.id,
    call_result: input.call_result,
    notes:       input.notes || null,
  })

  if (error) {
    console.error('[logCall]', error)
    return { success: false, error: 'فشل تسجيل المكالمة: ' + error.message }
  }

  revalidatePath('/reports/calls')
  return { success: true }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Fetch calls for today (server-side, respects RLS)
// ─────────────────────────────────────────────────────────────────────────────
export async function getTodayCalls() {
  const supabase = createClient()

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayISO = today.toISOString()

  const { data, error } = await supabase
    .from('call_logs')
    .select(`
      id,
      lead_id,
      lead_name,
      call_result,
      notes,
      called_at,
      caller:called_by (full_name)
    `)
    .gte('called_at', todayISO)
    .order('called_at', { ascending: false })

  if (error) {
    console.error('[getTodayCalls]', error)
    return []
  }

  return data || []
}
