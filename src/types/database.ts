// =============================================================================
//  CRM — Database Type Definitions
//  Keep in sync with: supabase/migrations/0001_initial_schema.sql
//
//  Auto-regenerate from a live project with:
//    npx supabase gen types typescript --project-id <id> > src/types/database.ts
//
//  Sections
//  ────────
//   A. ENUM types
//   B. Database interface (Supabase client generic)
//   C. Row-level convenience aliases
//   D. Application-layer domain types (validated shapes on top of base rows)
// =============================================================================


// ─────────────────────────────────────────────────────────────────────────────
// A.  ENUM Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Application role controlling RLS visibility and allowed actions.
 * Maps 1-to-1 with the `app_role` PostgreSQL ENUM.
 */
export type AppRole =
  | 'ADMIN'             // Full system access; all CRUD on all records
  | 'SALES_SUPERVISOR'  // Manages SALES_REPs; sees own + team leads
  | 'DATA_MANAGER'      // Bulk data operations; reads & writes all leads
  | 'SALES_REP'         // Restricted: own leads only, no delete

/**
 * Custom field widget types supported by the Field Builder.
 * Maps 1-to-1 with the `custom_field_type` PostgreSQL ENUM.
 *
 * UI rendering rules:
 *   SINGLE_LINE / EMAIL / PHONE / URL → <input type="text|email|tel|url">
 *   MULTI_LINE                        → <textarea>
 *   PICKLIST / RADIO_BUTTON           → single-select from system_fields.options
 *   MULTI_SELECT                      → multi-select from system_fields.options
 *   DATE / DATETIME                   → <input type="date|datetime-local">
 *   NUMBER / LONG_INT                 → <input type="number"> (integer)
 *   CURRENCY / DECIMAL / PERCENTAGE   → <input type="number"> (float, with formatting)
 *   AUTO_NUMBER                       → read-only, system-generated
 *   CHECKBOX                          → <input type="checkbox"> → boolean
 *   LOOKUP                            → relational reference picker
 *   FILE_UPLOAD / IMAGE_UPLOAD        → Supabase Storage uploader
 */
export type CustomFieldType =
  | 'SINGLE_LINE'
  | 'MULTI_LINE'
  | 'EMAIL'
  | 'PHONE'
  | 'PICKLIST'
  | 'MULTI_SELECT'
  | 'DATE'
  | 'DATETIME'
  | 'NUMBER'
  | 'AUTO_NUMBER'
  | 'CURRENCY'
  | 'DECIMAL'
  | 'PERCENTAGE'
  | 'LONG_INT'
  | 'CHECKBOX'
  | 'URL'
  | 'LOOKUP'
  | 'FILE_UPLOAD'
  | 'IMAGE_UPLOAD'
  | 'RADIO_BUTTON'

/**
 * CRM modules that can host dynamic system_fields.
 * Extensible — add new modules here and in the DB CHECK constraint.
 */
export type CrmModule = 'LEADS' | 'CONTACTS' | 'DEALS' | 'ACCOUNTS'

/**
 * DML operations captured by the audit trigger.
 */
export type AuditAction = 'INSERT' | 'UPDATE' | 'DELETE' | 'WHATSAPP_CHAT' | 'MASS_TRANSFER'

export type WaMessageDirection = 'inbound' | 'outbound'
export type WaMessageType = 'text' | 'image' | 'document' | 'template'
export type WaMessageStatus = 'sent' | 'delivered' | 'read' | 'failed'


// ─────────────────────────────────────────────────────────────────────────────
// B.  Database Interface  (Supabase client generic — `createClient<Database>()`)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The value type stored for a single dynamic field inside leads.custom_data.
 * We use `Json` (the Supabase standard) rather than `unknown` for compatibility
 * with the Supabase query builder's JSONB operators.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json }
  | Json[]

/** Typed map of custom field values. Keys are system_fields.field_name values. */
export type CustomData = Record<string, Json>

export interface Database {
  public: {
    Tables: {

      // ── profiles ──────────────────────────────────────────────────────────
      companies: {
        Row: { id: string; name: string; created_at: string }
        Insert: { id?: string; name: string; created_at?: string }
        Update: { name?: string }
      }
      countries: {
        Row: { id: string; company_id: string; name: string; code: string; created_at: string }
        Insert: { id?: string; company_id: string; name: string; code: string; created_at?: string }
        Update: { company_id?: string; name?: string; code?: string }
      }
      branches: {
        Row: { id: string; country_id: string; name: string; created_at: string }
        Insert: { id?: string; country_id: string; name: string; created_at?: string }
        Update: { country_id?: string; name?: string }
      }
      teams: {
        Row: { id: string; branch_id: string; name: string; created_at: string }
        Insert: { id?: string; branch_id: string; name: string; created_at?: string }
        Update: { branch_id?: string; name?: string }
      }
      roles: {
        Row: { id: string; name: string; scope_level: string; created_at: string }
        Insert: { id?: string; name: string; scope_level?: string; created_at?: string }
        Update: { name?: string; scope_level?: string }
      }
      permissions: {
        Row: { id: string; name: string; description: string | null; created_at: string }
        Insert: { id?: string; name: string; description?: string | null; created_at?: string }
        Update: { name?: string; description?: string | null }
      }
      role_permissions: {
        Row: { role_id: string; permission_id: string }
        Insert: { role_id: string; permission_id: string }
        Update: { role_id?: string; permission_id?: string }
      }
      user_permissions: {
        Row: { user_id: string; permission_id: string; is_granted: boolean }
        Insert: { user_id: string; permission_id: string; is_granted?: boolean }
        Update: { user_id?: string; permission_id?: string; is_granted?: boolean }
      }
      sys_audit_logs: {
        Row: { id: string; table_name: string; record_id: string; action: string; old_data: Json | null; new_data: Json | null; user_id: string | null; user_name: string | null; ip_address: string | null; created_at: string }
        Insert: { id?: string; table_name: string; record_id: string; action: string; old_data?: Json | null; new_data?: Json | null; user_id?: string | null; user_name?: string | null; ip_address?: string | null; created_at?: string }
        Update: { table_name?: string; record_id?: string; action?: string; old_data?: Json | null; new_data?: Json | null; user_id?: string | null; user_name?: string | null; ip_address?: string | null }
      }
      profiles: {
        Row: {
          id: string
          full_name: string
          role: AppRole
          is_active: boolean
          created_at: string
          updated_at: string
          dashboard_config: Json[] | null
          team_id: string | null
          dynamic_role_id: string | null
        }
        Insert: {
          /** Must equal auth.users.id — set once at signup. */
          id: string
          full_name?: string
          role?: AppRole
          is_active?: boolean
          created_at?: string
          updated_at?: string
          dashboard_config?: Json[] | null
          team_id?: string | null
          dynamic_role_id?: string | null
        }
        Update: {
          full_name?: string
          role?: AppRole
          is_active?: boolean
          /** Automatically managed by DB trigger — do not set manually. */
          updated_at?: string
          dashboard_config?: Json[] | null
          team_id?: string | null
          dynamic_role_id?: string | null
        }
      }

      // ── system_fields ─────────────────────────────────────────────────────
      system_fields: {
        Row: {
          id: string
          module: CrmModule
          /** Programmatic key. Used as the JSONB key in leads.custom_data. */
          field_name: string
          /** Human-readable label shown in the UI. */
          field_label: string
          field_type: CustomFieldType
          /**
           * Allowed option values for PICKLIST, MULTI_SELECT, RADIO_BUTTON.
           * Stored as a JSON array of strings: ["Hot", "Warm", "Cold"].
           * NULL for all other field types.
           * NOTE: Supabase returns JSONB as Json — cast to string[] after fetch.
           */
          options: Json | null
          is_required: boolean
          section_name: string
          /** Render order within section_name (ASC). Lower = appears first. */
          display_order: number
          is_active: boolean
          created_at: string
        }
        Insert: {
          id?: string
          module?: CrmModule
          field_name: string
          field_label: string
          field_type: CustomFieldType
          options?: Json | null
          is_required?: boolean
          section_name?: string
          display_order?: number
          is_active?: boolean
          created_at?: string
        }
        Update: {
          field_label?: string
          field_type?: CustomFieldType
          options?: Json | null
          is_required?: boolean
          section_name?: string
          display_order?: number
          is_active?: boolean
        }
      }

      // ── leads ─────────────────────────────────────────────────────────────
      leads: {
        Row: {
          id: string
          /** Profile responsible for this lead (الموظفة المسؤولة). */
          owner_id: string
          /** اسم العميل — required base column. */
          lead_name: string
          /**
           * الرقم الموحد — unique, required.
           * UNIQUE constraint at DB level prevents duplicate phone numbers.
           */
          unified_phone: string
          /** حالة العميل */
          lead_status: string | null
          /** مصدر العميل */
          lead_source: string | null
          /** تاريخ آخر تواصل — ISO 8601 date string (YYYY-MM-DD) */
          last_contact_date: string | null
          /**
           * Dynamic fields store.
           * Keys = system_fields.field_name
           * Values = typed per system_fields.field_type (validated at app layer)
           */
          custom_data: CustomData
          import_batch_id: string | null
          is_read: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          owner_id: string
          lead_name: string
          unified_phone: string
          lead_status?: string | null
          lead_source?: string | null
          last_contact_date?: string | null
          custom_data?: CustomData
          import_batch_id?: string | null
          is_read?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          owner_id?: string
          lead_name?: string
          unified_phone?: string
          lead_status?: string | null
          lead_source?: string | null
          last_contact_date?: string | null
          custom_data?: CustomData
          import_batch_id?: string | null
          is_read?: boolean
          /** Automatically managed by DB trigger — do not set manually. */
          updated_at?: string
        }
      }

      // ── audit_logs ────────────────────────────────────────────────────────
      audit_logs: {
        Row: {
          id: string
          entity_id: string
          entity: string
          action: string
          details: Json | null
          user_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          entity_id: string
          entity?: string
          action?: string
          details?: Json | null
          user_id?: string | null
          created_at?: string
        }
        /** Audit logs are append-only — no updates allowed. */
        Update: Record<string, never>
      }

      // ── lead_notes ────────────────────────────────────────────────────────
      lead_notes: {
        Row: {
          id: string
          lead_id: string
          note_text: string
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          lead_id: string
          note_text: string
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          note_text?: string
          updated_at?: string
        }
      }

      // ── wa_accounts ───────────────────────────────────────────────────────
      wa_accounts: {
        Row: {
          id: string
          phone_number: string
          display_name: string
          wa_account_id: string
          access_token: string
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          phone_number: string
          display_name: string
          wa_account_id: string
          access_token: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          phone_number?: string
          display_name?: string
          wa_account_id?: string
          access_token?: string
          is_active?: boolean
          updated_at?: string
        }
      }

      // ── wa_conversations ──────────────────────────────────────────────────
      wa_conversations: {
        Row: {
          id: string
          lead_id: string
          wa_account_id: string
          last_message_at: string | null
          unread_count: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          lead_id: string
          wa_account_id: string
          last_message_at?: string | null
          unread_count?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          lead_id?: string
          wa_account_id?: string
          last_message_at?: string | null
          unread_count?: number
          updated_at?: string
        }
      }

      // ── wa_messages ───────────────────────────────────────────────────────
      wa_messages: {
        Row: {
          id: string
          conversation_id: string
          meta_message_id: string
          direction: WaMessageDirection
          message_type: WaMessageType
          content: Json
          status: WaMessageStatus | null
          created_at: string
        }
        Insert: {
          id?: string
          conversation_id: string
          meta_message_id: string
          direction: WaMessageDirection
          message_type: WaMessageType
          content: Json
          status?: WaMessageStatus | null
          created_at?: string
        }
        Update: {
          conversation_id?: string
          meta_message_id?: string
          direction?: WaMessageDirection
          message_type?: WaMessageType
          content?: Json
          status?: WaMessageStatus | null
        }
      },
      // ── system_settings ───────────────────────────────────────────────────
      system_settings: {
        Row: {
          id: string
          key: string
          value: Json
          updated_at: string
        }
        Insert: {
          id?: string
          key: string
          value: Json
          updated_at?: string
        }
        Update: {
          key?: string
          value?: Json
          updated_at?: string
        }
      }
    }

    Views: Record<string, never>

    Functions: {
      /** Returns the app_role of the currently authenticated user. */
      current_user_role: {
        Args: Record<string, never>
        Returns: AppRole
      }
      get_dynamic_chart_data: {
        Args: {
          x_col: string
          y_col: string
          op: string
          sub_col?: string | null
          date_col?: string | null
          start_date?: string | null
          end_date?: string | null
          owner_id_filter?: string | null
        }
        Returns: Json
      }
      has_permission: {
        Args: { req_permission: string }
        Returns: boolean
      }
      get_users_in_my_scope: {
        Args: { p_user_id: string }
        Returns: string[]
      }
    }

    Enums: {
      app_role: AppRole
      custom_field_type: CustomFieldType
      wa_message_direction: WaMessageDirection
      wa_message_type: WaMessageType
      wa_message_status: WaMessageStatus
    }
  }
}


// ─────────────────────────────────────────────────────────────────────────────
// C.  Row-level convenience aliases
//     Use these throughout the application instead of the verbose generic path.
// ─────────────────────────────────────────────────────────────────────────────

export type Profile        = Database['public']['Tables']['profiles']['Row']
export type ProfileInsert  = Database['public']['Tables']['profiles']['Insert']
export type ProfileUpdate  = Database['public']['Tables']['profiles']['Update']

export type SystemField       = Database['public']['Tables']['system_fields']['Row']
export type SystemFieldInsert = Database['public']['Tables']['system_fields']['Insert']
export type SystemFieldUpdate = Database['public']['Tables']['system_fields']['Update']

export type Lead        = Database['public']['Tables']['leads']['Row']
export type LeadInsert  = Database['public']['Tables']['leads']['Insert']
export type LeadUpdate  = Database['public']['Tables']['leads']['Update']

export type AuditLog    = Database['public']['Tables']['audit_logs']['Row']

export type LeadNote       = Database['public']['Tables']['lead_notes']['Row']
export type LeadNoteInsert = Database['public']['Tables']['lead_notes']['Insert']

export type WaAccount        = Database['public']['Tables']['wa_accounts']['Row']
export type WaAccountInsert  = Database['public']['Tables']['wa_accounts']['Insert']
export type WaAccountUpdate  = Database['public']['Tables']['wa_accounts']['Update']

export type WaConversation        = Database['public']['Tables']['wa_conversations']['Row']
export type WaConversationInsert  = Database['public']['Tables']['wa_conversations']['Insert']
export type WaConversationUpdate  = Database['public']['Tables']['wa_conversations']['Update']

export type WaMessage        = Database['public']['Tables']['wa_messages']['Row']
export type WaMessageInsert  = Database['public']['Tables']['wa_messages']['Insert']
export type WaMessageUpdate  = Database['public']['Tables']['wa_messages']['Update']

export type SystemSetting        = Database['public']['Tables']['system_settings']['Row']

// ─────────────────────────────────────────────────────────────────────────────
// D.  Application-layer domain types
//     Validated / enriched shapes built on top of raw DB rows.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A system_fields row whose options array is guaranteed to be non-null.
 * Use this type when rendering PICKLIST, MULTI_SELECT, or RADIO_BUTTON widgets.
 */
export type SystemFieldWithOptions = SystemField & {
  options: string[]
  field_type: Extract<CustomFieldType, 'PICKLIST' | 'MULTI_SELECT' | 'RADIO_BUTTON'>
}

/**
 * A lead row with the owner's profile data joined in.
 * Returned by queries that JOIN profiles ON leads.owner_id = profiles.id.
 */
export type LeadWithOwner = Lead & {
  owner: Pick<Profile, 'id' | 'full_name' | 'role'>
}

/**
 * Fields grouped by section for rendering a dynamic form layout.
 * Produced by the `groupFieldsBySection` utility.
 */
export type FieldSection = {
  section_name: string
  fields: SystemField[]
}

/**
 * Payload produced when the user submits a lead form.
 * base: the hardcoded columns.
 * custom: a validated key-value map for custom_data.
 */
export type LeadFormPayload = {
  base: Omit<LeadInsert, 'custom_data'>
  custom: CustomData
}

/**
 * Type guard — narrows a SystemField to one that has options.
 */
export function hasOptions(field: SystemField): field is SystemFieldWithOptions {
  return (
    field.options !== null &&
    Array.isArray(field.options) &&
    ['PICKLIST', 'MULTI_SELECT', 'RADIO_BUTTON'].includes(field.field_type)
  )
}
