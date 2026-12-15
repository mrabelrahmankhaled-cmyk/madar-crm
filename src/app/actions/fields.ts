'use server'

import { canManageSettings } from '@/lib/auth/canManageSettings'
import { revalidatePath, revalidateTag } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import {
  createFieldSchema,
  requiresOptions,
  type CreateFieldInput,
} from '@/lib/validations/field.schema'
import type { AppRole, Json } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Server Action Result type
// ─────────────────────────────────────────────────────────────────────────────

export type ActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> }

// ─────────────────────────────────────────────────────────────────────────────
//  Helper: resolve the caller's role
// ─────────────────────────────────────────────────────────────────────────────

async function checkManageSettingsPerm(): Promise<boolean> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  return canManageSettings(supabase)
}


/** Fields the lead forms cannot work without: never deleted or hidden. */
const CORE_LEAD_FIELDS = ['lead_name', 'unified_phone']

async function isCoreField(supabase: any, fieldId: string): Promise<boolean> {
  const { data } = await supabase.from('system_fields').select('field_name').eq('id', fieldId).maybeSingle()
  return !!data && CORE_LEAD_FIELDS.includes(data.field_name)
}

// ─────────────────────────────────────────────────────────────────────────────
//  createSystemField
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Server Action: validates the incoming form data, checks the caller is an
 * ADMIN, then inserts a new row into public.system_fields.
 */
export async function createSystemField(
  rawData: CreateFieldInput,
): Promise<ActionResult<{ id: string }>> {
  // ── 1. Validate input ─────────────────────────────────────────────────────
  const parsed = createFieldSchema.safeParse(rawData)
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {}
    for (const [key, issues] of Object.entries(
      parsed.error.flatten().fieldErrors,
    )) {
      fieldErrors[key] = issues ?? []
    }
    return {
      success: false,
      error: 'Validation failed. Please check the form fields.',
      fieldErrors,
    }
  }

  const data = parsed.data

  // ── 2. Auth check ─────────────────────────────────────────
  const hasPerm = await checkManageSettingsPerm()
  if (!hasPerm) {
    return { success: false, error: 'Forbidden: insufficient permissions to manage system fields.' }
  }

  // ── 3. Insert into DB ─────────────────────────────────────────────────────
  // options is typed as Json in the DB schema (JSONB column)
  const optionsJson: Json | null =
    requiresOptions(data.field_type) && data.options?.length
      ? (data.options.map((o) => o.value) as Json)   // string[] is a valid Json
      : null

  const supabase = createClient()

  const { data: inserted, error: insertError } = await (supabase
    .from('system_fields') as unknown as {
      insert: (record: unknown) => {
        select: (columns: string) => {
          single: () => Promise<{ data: { id: string } | null; error: { code: string; message: string } | null }>
        }
      }
    })
    .insert({
      module:         data.module,
      field_name:     data.field_name,
      field_label:    data.field_label,
      field_type:     data.field_type,
      section_name:   data.section_name,
      display_order:  data.display_order,
      is_required:    data.is_required,
      is_active:      data.is_active,
      options:        optionsJson,
    })
    .select('id')
    .single()

  if (insertError) {
    // Unique constraint on (module, field_name)
    if (insertError.code === '23505') {
      return {
        success: false,
        error: `A field named "${data.field_name}" already exists in the ${data.module} module.`,
        fieldErrors: {
          field_name: [`"${data.field_name}" is already taken in this module.`],
        },
      }
    }
    return { success: false, error: insertError.message }
  }

  if (!inserted) return { success: false, error: 'Insert returned no data.' }

  // ── 4. Revalidate the page & cache ──────────────────────────────────────────
  revalidateTag('system_fields')
  revalidatePath('/settings/fields')
  revalidatePath('/leads')

  return { success: true, data: { id: inserted.id } }
}

// ─────────────────────────────────────────────────────────────────────────────
//  toggleFieldActive
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Server Action: toggles is_active on a system_fields row.
 * Only ADMIN may call this.
 */
export async function toggleFieldActive(
  fieldId: string,
  isActive: boolean,
): Promise<ActionResult> {
  const hasPerm = await checkManageSettingsPerm()
  if (!hasPerm) return { success: false, error: 'Forbidden: insufficient permissions.' }

  const supabase = createClient()
  if (!isActive && await isCoreField(supabase, fieldId)) {
    return { success: false, error: 'لا يمكن إخفاء اسم العميل أو رقم الهاتف؛ هما حقلان أساسيان.' }
  }

  const { error } = await (supabase
    .from('system_fields') as unknown as {
      update: (record: unknown) => {
        eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>
      }
    })
    .update({ is_active: isActive })
    .eq('id', fieldId)

  if (error) return { success: false, error: error.message }

  revalidateTag('system_fields')
  revalidatePath('/settings/fields')
  revalidatePath('/leads')
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  updateSystemField
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Server Action: updates an existing system field.
 * Only ADMIN may call this. field_name is intentionally ignored.
 */
export async function updateSystemField(
  fieldId: string,
  rawData: CreateFieldInput,
): Promise<ActionResult> {
  const parsed = createFieldSchema.safeParse(rawData)
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {}
    for (const [key, issues] of Object.entries(parsed.error.flatten().fieldErrors)) {
      fieldErrors[key] = issues ?? []
    }
    return { success: false, error: 'Validation failed.', fieldErrors }
  }

  const hasPerm = await checkManageSettingsPerm()
  if (!hasPerm) return { success: false, error: 'Forbidden: insufficient permissions to manage system fields.' }

  const data = parsed.data
  const optionsJson: Json | null =
    requiresOptions(data.field_type) && data.options?.length
      ? (data.options.map((o) => o.value) as Json)
      : null

  const supabase = createClient()

  const { error: updateError } = await (supabase
    .from('system_fields') as unknown as {
      update: (record: unknown) => {
        eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>
      }
    })
    .update({
      module:         data.module,
      // INTENTIONALLY OMITTED: field_name
      field_label:    data.field_label,
      field_type:     data.field_type,
      section_name:   data.section_name,
      display_order:  data.display_order,
      is_required:    data.is_required,
      is_active:      data.is_active,
      options:        optionsJson,
    })
    .eq('id', fieldId)

  if (updateError) return { success: false, error: updateError.message }

  revalidateTag('system_fields')
  revalidatePath('/settings/fields')
  // We should also revalidate /leads in case options were changed
  revalidatePath('/leads')
  return { success: true, data: undefined }
}

// ─────────────────────────────────────────────────────────────────────────────
//  saveLayoutOrder
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Server Action: updates the layout of multiple fields at once.
 */
export async function saveLayoutOrder(
  updates: { id: string; section_name: string; display_order: number }[]
): Promise<ActionResult> {
  const hasPerm = await checkManageSettingsPerm()
  if (!hasPerm) return { success: false, error: 'Forbidden: insufficient permissions to manage system fields.' }

  const supabase = createClient()

  // Use Promise.all to update each field individually (acceptable for < 100 fields)
  try {
    const promises = updates.map((update) => {
      return (supabase.from('system_fields') as unknown as {
        update: (record: unknown) => {
          eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>
        }
      })
        .update({
          section_name: update.section_name,
          display_order: update.display_order,
        })
        .eq('id', update.id)
    })

    const results = await Promise.all(promises)
    const firstError = results.find((r) => r.error)
    if (firstError?.error) {
      return { success: false, error: firstError.error.message }
    }

    revalidateTag('system_fields')
    revalidatePath('/settings/fields')
    revalidatePath('/settings/layouts')
    revalidatePath('/leads')
    return { success: true, data: undefined }
  } catch (error) {
    console.error('saveLayoutOrder error:', error)
    return { success: false, error: 'Failed to update layout.' }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  deleteField
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Server Action: completely removes a field from system_fields.
 */
export async function deleteField(fieldId: string): Promise<ActionResult> {
  const hasPerm = await checkManageSettingsPerm()
  if (!hasPerm) return { success: false, error: 'Forbidden: insufficient permissions to manage system fields.' }

  const supabase = createClient()
  if (await isCoreField(supabase, fieldId)) {
    return { success: false, error: 'لا يمكن حذف اسم العميل أو رقم الهاتف؛ هما حقلان أساسيان.' }
  }

  const { error } = await supabase
    .from('system_fields')
    .delete()
    .eq('id', fieldId)

  if (error) return { success: false, error: error.message }

  revalidateTag('system_fields')
  revalidatePath('/settings/fields')
  revalidatePath('/settings/layouts')
  revalidatePath('/leads')
  return { success: true, data: undefined }
}
