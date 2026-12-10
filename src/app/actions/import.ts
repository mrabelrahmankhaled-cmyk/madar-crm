'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { normalizePhoneNumber, normalizeDate } from '@/lib/utils/phone'
import { logAuditAction } from '@/lib/utils/audit'
import type { AppRole, CustomData, Json } from '@/types/database'
import { getTenantAdmin } from '@/lib/supabase/tenant'

// ─────────────────────────────────────────────────────────────────────────────
//  Shared types (exported so the client wizard can share them)
// ─────────────────────────────────────────────────────────────────────────────

/** A single mapped + normalised row ready for DB insertion. */
export interface ImportLeadRow {
  lead_name:         string
  unified_phone:     string
  lead_source?:      string | null
  lead_status?:      string | null
  last_contact_date?: string | null
  assigned_rep_name?: string | null
  owner_id?:         string | null
  notes?:            string | null
  custom_data:       Record<string, string | number | boolean | null>
}

/** Result returned to the client wizard after the import. */
export interface ImportResult {
  /** Total rows received from the client. */
  total:        number
  /** Rows skipped before DB because lead_name or phone was empty. */
  invalidRows:  number
  /** Count of rows successfully upserted (approximation — see note). */
  upserted:     number
  /** Count of rows skipped by the DB due to duplicate unified_phone. */
  duplicates:   number
  /** Non-duplicate DB errors (e.g., RLS violation). */
  errors:       string[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  Internal constants
// ─────────────────────────────────────────────────────────────────────────────

const BATCH_SIZE = 100

// ─────────────────────────────────────────────────────────────────────────────
//  Helper — resolve caller
// ─────────────────────────────────────────────────────────────────────────────

async function getCallerProfile(): Promise<{ userId: string; role: AppRole } | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single<{ role: AppRole }>()

  if (!data) return null
  return { userId: user.id, role: data.role }
}

// ─────────────────────────────────────────────────────────────────────────────
//  bulkImportLeads
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bulk-upserts an array of mapped lead rows.
 *
 * Strategy for the `unified_phone` UNIQUE constraint:
 *   We use `.upsert(rows, { onConflict: 'unified_phone', ignoreDuplicates: true })`
 *   which instructs Postgres to silently skip conflicting rows rather than
 *   aborting the entire batch. This means existing leads are NOT updated —
 *   they are simply left unchanged.
 *
 * The `duplicates` count is estimated by comparing the number of rows sent
 * to each batch against the Supabase `count` header returned after insert.
 *
 * @throws Never — all errors are caught and returned in `ImportResult.errors`.
 */
export async function bulkImportLeads(
  rawRows: ImportLeadRow[],
): Promise<ImportResult> {
  const result: ImportResult = {
    total:       rawRows.length,
    invalidRows: 0,
    upserted:    0,
    duplicates:  0,
    errors:      [],
  }

  // ── 1. Auth check ──────────────────────────────────────────────────────────
  const caller = await getCallerProfile()
  if (!caller) {
    result.errors.push('Unauthorized: please log in before importing.')
    return result
  }
  const supabase = createClient()
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'import_excel' })

  // Only users with import_excel permission may bulk import
  if (!hasPerm) {
    result.errors.push('Forbidden: insufficient permissions to perform bulk imports.')
    return result
  }

  // ── 2. Initialize client and fetch profiles ───────────────────────────────
  const adminClient = (await getTenantAdmin()).admin as any
  
  // Fetch profiles to map assigned_rep_name to owner_id by full_name
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name')

  // Fetch auth users to map by email
  const { data: authData } = await adminClient.auth.admin.listUsers()
  const authUsers = authData?.users || []

  const nameToIdMap: Record<string, string> = {}
  if (profiles) {
    for (const p of profiles as { id: string; full_name: string | null }[]) {
      if (p.full_name) {
        nameToIdMap[p.full_name.trim().toLowerCase()] = p.id
      }
    }
  }
  
  // Add emails to the same map so it resolves seamlessly if the user typed an email
  for (const u of authUsers) {
    if (u.email) {
      nameToIdMap[u.email.trim().toLowerCase()] = u.id
    }
  }

  const batchId = crypto.randomUUID()

  // ── 3. Sanitise & normalise rows ──────────────────────────────────────────
  const validRows: {
    import_batch_id:   string
    owner_id:          string
    lead_name:         string
    unified_phone:     string
    lead_source:       string | null
    lead_status:       string | null
    last_contact_date: string | null
    notes:             string | null
    custom_data:       Json
  }[] = []

  for (const row of rawRows) {
    const phone = normalizePhoneNumber(row.unified_phone)
    const name  = row.lead_name.trim() || 'بدون اسم'

    // Phone is strictly required
    if (!phone) {
      result.invalidRows++
      continue
    }

    // If owner_id is provided directly in mapping, use it.
    // If assigned_rep_name is provided, try to find a matching profile ID.
    // Otherwise fallback to caller id.
    let finalOwnerId = caller.userId
    if (row.owner_id) {
      finalOwnerId = row.owner_id
    } else if (row.assigned_rep_name) {
      const match = nameToIdMap[row.assigned_rep_name.trim().toLowerCase()]
      if (match) finalOwnerId = match
    }

    // Build clean custom_data object
    const cleanCustom: CustomData = {}
    for (const [k, v] of Object.entries(row.custom_data)) {
      if (v !== '' && v !== undefined && v !== null) {
        cleanCustom[k] = v as Json
      }
    }

    // Normalise date if present
    const contactDate = row.last_contact_date
      ? normalizeDate(row.last_contact_date) || null
      : null

    validRows.push({
      import_batch_id:   batchId,
      owner_id:          finalOwnerId,
      lead_name:         name,
      unified_phone:     phone,
      lead_source:       row.lead_source || null,
      lead_status:       row.lead_status?.trim() || 'عميل جديد',
      last_contact_date: contactDate,
      notes:             row.notes || null,
      custom_data:       cleanCustom as Json,
    })
  }

  if (validRows.length === 0) {
    // Log the bulk import action even if everything was invalid
    await logAuditAction({
      userId: caller.userId,
      action: 'IMPORT',
      entity: 'LEAD',
      details: { 
        batch_id: batchId,
        upserted: 0,
        duplicates: 0,
        invalid: result.invalidRows
      },
    })
    return result  // nothing valid to insert
  }

  // ── 4. Upsert in batches ──────────────────────────────────────────────────
  const duplicateDetails: Array<{ name: string; phone: string }> = []

  for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
    const batch = validRows.slice(i, i + BATCH_SIZE)

    try {
      // Exclude 'notes' from the objects we send to the leads table
      const leadsBatch = batch.map(({ notes, ...rest }) => rest)

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, count, error } = await (adminClient.from('leads') as any)
        .upsert(leadsBatch, {
          onConflict:       'tenant_id,unified_phone', // phone is unique per tenant
          ignoreDuplicates: true,
          count:            'exact',       // ask PostgREST for the affected-row count
        })
        .select('id, unified_phone') as { data: any[] | null; count: number | null; error: { code: string; message: string } | null }

      if (error) {
        // If the whole batch failed (rare — most errors are caught by ignoreDuplicates)
        result.errors.push(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: ${error.message}`)
        continue
      }

      // data contains the rows actually inserted
      const insertedPhones = new Set(data?.map((d: any) => d.unified_phone) || [])
      const notesToInsert: any[] = []
      
      // Determine which rows in the batch were NOT inserted (hence, duplicated)
      for (const row of batch) {
        if (!insertedPhones.has(row.unified_phone)) {
          duplicateDetails.push({ name: row.lead_name, phone: row.unified_phone })
        } else if (row.notes) {
          // If the row was inserted and it has notes, queue them for lead_notes
          const insertedLead = data?.find((d: any) => d.unified_phone === row.unified_phone)
          if (insertedLead?.id) {
            notesToInsert.push({
              lead_id: insertedLead.id,
              created_by: caller.userId,
              note_text: row.notes,
            })
          }
        }
      }

      // Insert notes if any
      if (notesToInsert.length > 0) {
        const { error: notesError } = await adminClient.from('lead_notes').insert(notesToInsert)
        if (notesError) {
          result.errors.push(`Batch ${Math.floor(i / BATCH_SIZE) + 1} notes error: ${notesError.message}`)
        }
      }

      const inserted   = data?.length ?? (count ?? 0)
      const skipped    = batch.length - inserted

      result.upserted   += inserted
      result.duplicates += skipped

    } catch (err) {
      result.errors.push(
        `Batch ${Math.floor(i / BATCH_SIZE) + 1}: ${err instanceof Error ? err.message : 'Unknown error'}`,
      )
    }
  }

  // ── 5. Log the bulk import action ───────────────────────────────────────────
  // We log this regardless of whether upserted > 0 so that imports consisting 
  // entirely of duplicates or invalid rows still show up in the history.
  await logAuditAction({
    userId: caller.userId,
    action: 'IMPORT',
    entity: 'LEAD',
    details: { 
      batch_id: batchId,
      upserted: result.upserted,
      duplicates: result.duplicates,
      invalid: result.invalidRows,
      duplicated_leads: duplicateDetails
    },
  })

  if (result.upserted > 0) {
    revalidatePath('/leads')
  }

  return result
}

// ─────────────────────────────────────────────────────────────────────────────
//  rollbackImport
// ─────────────────────────────────────────────────────────────────────────────

export async function rollbackImport(batchId: string): Promise<{ success: boolean; message: string }> {
  const caller = await getCallerProfile()
  if (!caller) {
    return { success: false, message: 'Unauthorized' }
  }

  const supabase = createClient()
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'import_excel' })
  if (!hasPerm) {
    return { success: false, message: 'Forbidden: insufficient permissions to perform rollbacks.' }
  }

  const adminClient = (await getTenantAdmin()).admin as any

  try {
    // Delete leads associated with this batch
    const { error } = await supabase
      .from('leads')
      .delete()
      .eq('import_batch_id', batchId)

    if (error) {
      return { success: false, message: error.message }
    }

    // Mark the original import audit log as rolled back
    const { data: originalLog } = await adminClient
      .from('audit_logs')
      .select('id, details')
      .eq('action', 'IMPORT')
      .eq('entity', 'LEAD')
      .filter('details->>batch_id', 'eq', batchId)
      .single()

    if (originalLog) {
      await adminClient
        .from('audit_logs')
        .update({ details: { ...(originalLog.details as any), rolled_back: true } })
        .eq('id', originalLog.id)
    }

    // Log the rollback action
    await logAuditAction({
      userId: caller.userId,
      action: 'DELETE',
      entity: 'LEAD',
      details: { 
        batch_id: batchId,
        action_type: 'ROLLBACK_IMPORT'
      },
    })
    
    revalidatePath('/leads')
    revalidatePath('/settings/import')
    revalidatePath('/settings/import-history')
    return { success: true, message: 'تم استرجاع الاستيراد بنجاح وحذف العملاء.' }
    
  } catch (err: any) {
    return { success: false, message: err.message || 'Unknown error during rollback.' }
  }
}
