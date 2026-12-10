import { z } from 'zod'
import type { CustomFieldType, CrmModule } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Field Builder — Zod v3 Validation Schema
// ─────────────────────────────────────────────────────────────────────────────

/** Field types that require a populated `options` array */
export const OPTION_FIELD_TYPES = [
  'PICKLIST',
  'MULTI_SELECT',
  'RADIO_BUTTON',
] as const satisfies readonly CustomFieldType[]

export type OptionFieldType = (typeof OPTION_FIELD_TYPES)[number]

export function requiresOptions(type: CustomFieldType): type is OptionFieldType {
  return (OPTION_FIELD_TYPES as readonly string[]).includes(type)
}

/** All 20 custom_field_type ENUM values (must match SQL ENUM exactly) */
export const CUSTOM_FIELD_TYPES = [
  'SINGLE_LINE',
  'MULTI_LINE',
  'EMAIL',
  'PHONE',
  'PICKLIST',
  'MULTI_SELECT',
  'DATE',
  'DATETIME',
  'NUMBER',
  'AUTO_NUMBER',
  'CURRENCY',
  'DECIMAL',
  'PERCENTAGE',
  'LONG_INT',
  'CHECKBOX',
  'URL',
  'LOOKUP',
  'FILE_UPLOAD',
  'IMAGE_UPLOAD',
  'RADIO_BUTTON',
] as const satisfies readonly CustomFieldType[]

export const CRM_MODULES = [
  'LEADS',
] as const satisfies readonly CrmModule[]

// ── Zod schema (Zod v3 API) ──────────────────────────────────────────────────
export const createFieldSchema = z
  .object({
    field_label: z
      .string({ required_error: 'Label is required' })
      .min(2, 'Label must be at least 2 characters')
      .max(80, 'Label must be 80 characters or fewer')
      .trim(),

    field_name: z
      .string({ required_error: 'Field name is required' })
      .min(2, 'Field name must be at least 2 characters')
      .max(60, 'Field name must be 60 characters or fewer')
      .regex(
        /^[a-z][a-z0-9_]*$/,
        'Must start with a letter and contain only lowercase letters, numbers, and underscores',
      ),

    field_type: z.enum(
      // Zod v3 z.enum() requires a non-empty tuple — cast the const array
      CUSTOM_FIELD_TYPES as unknown as [CustomFieldType, ...CustomFieldType[]],
      { required_error: 'Please select a field type' },
    ),

    module: z
      .enum(CRM_MODULES as unknown as [CrmModule, ...CrmModule[]])
      .default('LEADS'),

    section_name: z
      .string()
      .min(1, 'Section name is required')
      .max(60, 'Section name must be 60 characters or fewer')
      .trim()
      .default('General'),

    display_order: z
      .number({ invalid_type_error: 'Display order must be a number' })
      .int('Display order must be a whole number')
      .min(0, 'Display order cannot be negative')
      .default(0),

    is_required: z.boolean().default(false),

    is_active: z.boolean().default(true),

    /**
     * Options array — required when field_type is PICKLIST, MULTI_SELECT,
     * or RADIO_BUTTON. Stored as [{value: string}] by useFieldArray.
     */
    options: z
      .array(
        z.object({
          value: z
            .string()
            .min(1, 'Option cannot be empty')
            .max(100, 'Option must be 100 characters or fewer')
            .trim(),
        }),
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (requiresOptions(data.field_type)) {
      if (!data.options || data.options.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `At least one option is required for ${data.field_type} fields`,
          path: ['options'],
        })
      }
    }
  })

export type CreateFieldInput = z.infer<typeof createFieldSchema>

/**
 * Converts a human-readable label into a safe programmatic field_name.
 * "Job Title"       → "job_title"
 * "Follow-Up Date!" → "follow_up_date"
 */
export function labelToFieldName(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')    // strip special chars
    .replace(/\s+/g, '_')            // spaces → underscores
    .replace(/^(\d)/, '_$1')         // can't start with a digit
    .slice(0, 60)
}
