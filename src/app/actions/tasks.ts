'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

// ─────────────────────────────────────────────────────────────────────────────
//  Shared types
// ─────────────────────────────────────────────────────────────────────────────

export type TaskActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string }

export interface LeadTask {
  id:           string
  lead_id:      string
  owner_id:     string
  title:        string
  due_date:     string   // ISO 8601 with timezone
  is_completed: boolean
  created_at:   string
}

// ─────────────────────────────────────────────────────────────────────────────
//  Internal auth helper
// ─────────────────────────────────────────────────────────────────────────────

async function getAuthUser(): Promise<{ id: string } | null> {
  const supabase = createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()
  if (error || !user) return null
  return { id: user.id }
}

// ─────────────────────────────────────────────────────────────────────────────
//  createTask
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Inserts a new follow-up task attached to a lead.
 * owner_id is always set to the calling user's UID; RLS enforces this.
 *
 * @param leadId   UUID of the lead this task belongs to.
 * @param title    Short description of the task (e.g. "مكالمة تأكيد الحجز").
 * @param dueDate  ISO 8601 datetime string (with timezone).
 */
export async function createTask(
  leadId: string,
  title: string,
  dueDate: string,
): Promise<TaskActionResult<LeadTask>> {
  // ── 1. Auth ───────────────────────────────────────────────────────────────
  const user = await getAuthUser()
  if (!user) return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }

  // ── 2. Validate ───────────────────────────────────────────────────────────
  const trimmedTitle = title?.trim()
  if (!trimmedTitle) return { success: false, error: 'عنوان المهمة مطلوب.' }
  if (!dueDate)       return { success: false, error: 'تاريخ الاستحقاق مطلوب.' }

  const parsed = new Date(dueDate)
  if (isNaN(parsed.getTime())) {
    return { success: false, error: 'تاريخ الاستحقاق غير صالح.' }
  }

  // ── 3. Insert ─────────────────────────────────────────────────────────────
  const supabase = createClient()

  const { data, error } = await (supabase.from('lead_tasks') as any)
    .insert({
      lead_id:      leadId,
      owner_id:     user.id,
      title:        trimmedTitle,
      due_date:     parsed.toISOString(),
      is_completed: false,
    })
    .select('*')
    .single() as { data: LeadTask | null; error: { message: string } | null }

  if (error || !data) {
    console.error('[createTask]', error)
    return { success: false, error: error?.message ?? 'فشل إنشاء المهمة.' }
  }

  revalidatePath(`/leads/${leadId}`)
  return { success: true, data }
}

// ─────────────────────────────────────────────────────────────────────────────
//  toggleTaskCompletion
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Flips the is_completed flag on a task.
 * RLS UPDATE policy ensures the caller owns the task (or is ADMIN).
 *
 * @param taskId      UUID of the task to toggle.
 * @param isCompleted The new completed state (true = done).
 * @param leadId      UUID of the lead (used for cache revalidation).
 */
export async function toggleTaskCompletion(
  taskId: string,
  isCompleted: boolean,
  leadId: string,
): Promise<TaskActionResult<LeadTask>> {
  const user = await getAuthUser()
  if (!user) return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }

  const supabase = createClient()

  const { data, error } = await (supabase.from('lead_tasks') as any)
    .update({ is_completed: isCompleted })
    .eq('id', taskId)
    .select('*')
    .single() as { data: LeadTask | null; error: { message: string } | null }

  if (error || !data) {
    console.error('[toggleTaskCompletion]', error)
    return { success: false, error: error?.message ?? 'فشل تحديث المهمة.' }
  }

  revalidatePath(`/leads/${leadId}`)
  return { success: true, data }
}

// ─────────────────────────────────────────────────────────────────────────────
//  deleteTask
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Permanently deletes a task.
 * RLS DELETE policy ensures the caller owns the task (or is ADMIN).
 *
 * @param taskId  UUID of the task to delete.
 * @param leadId  UUID of the lead (used for cache revalidation).
 */
export async function deleteTask(
  taskId: string,
  leadId: string,
): Promise<TaskActionResult<void>> {
  const user = await getAuthUser()
  if (!user) return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }

  const supabase = createClient()

  const { error } = await (supabase.from('lead_tasks') as any)
    .delete()
    .eq('id', taskId) as { error: { message: string } | null }

  if (error) {
    console.error('[deleteTask]', error)
    return { success: false, error: error.message }
  }

  revalidatePath(`/leads/${leadId}`)
  return { success: true, data: undefined }
}
