'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import type { LeadNote } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Shared result type
// ─────────────────────────────────────────────────────────────────────────────

export type NoteActionResult<T = void> =
  | { success: true;  data: T }
  | { success: false; error: string }

/** A note row joined with the author's profile name */
export type NoteWithAuthor = LeadNote & {
  author: { full_name: string } | null
}

// ─────────────────────────────────────────────────────────────────────────────
//  addLeadNote
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Inserts a new note on a lead.
 * - created_by is always set to auth.uid() — the RLS INSERT policy enforces this.
 * - Returns the inserted note joined with author profile for optimistic display.
 *
 * @param leadId  UUID of the lead to attach the note to.
 * @param noteText  The text body of the note.
 */
export async function addLeadNote(
  leadId: string,
  noteText: string,
): Promise<NoteActionResult<NoteWithAuthor>> {
  const supabase = createClient()

  // ── 1. Auth ────────────────────────────────────────────────────────────────
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }
  }

  // ── 2. Validate ────────────────────────────────────────────────────────────
  const trimmed = noteText?.trim()
  if (!trimmed) {
    return { success: false, error: 'لا يمكن إضافة ملاحظة فارغة.' }
  }
  if (trimmed.length > 5000) {
    return { success: false, error: 'الملاحظة أطول من الحد المسموح به (5000 حرف).' }
  }

  // ── 3. Insert ──────────────────────────────────────────────────────────────
  const { data, error } = await (supabase.from('lead_notes') as any)
    .insert({
      lead_id:    leadId,
      created_by: user.id,
      note_text:  trimmed,
    })
    .select(`
      *,
      author:profiles!created_by ( full_name )
    `)
    .single() as { data: NoteWithAuthor | null; error: { message: string } | null }

  if (error || !data) {
    console.error('[addLeadNote]', error)
    return { success: false, error: error?.message ?? 'فشل إضافة الملاحظة.' }
  }

  revalidatePath(`/leads/${leadId}`)
  return { success: true, data }
}

// ─────────────────────────────────────────────────────────────────────────────
//  deleteLeadNote
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Permanently deletes a note.
 * RLS DELETE policy: only the note author or ADMIN can delete.
 *
 * @param noteId  UUID of the note to delete.
 * @param leadId  UUID of the lead (used for cache revalidation).
 */
export async function deleteLeadNote(
  noteId: string,
  leadId: string,
): Promise<NoteActionResult<void>> {
  const supabase = createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return { success: false, error: 'غير مصرح لك بهذا الإجراء.' }
  }

  const { error } = await (supabase.from('lead_notes') as any)
    .delete()
    .eq('id', noteId) as { error: { message: string } | null }

  if (error) {
    console.error('[deleteLeadNote]', error)
    return { success: false, error: error.message }
  }

  revalidatePath(`/leads/${leadId}`)
  return { success: true, data: undefined }
}
