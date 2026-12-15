// Server-side lead list filters, shared by the /leads page and the Excel
// export so an export always contains exactly what the list shows.
// All user text is escaped (see lib/search/leadSearch); field names and sort
// columns coming from the URL are restricted to known identifiers.
import { buildLeadSearchOrFilter, escapeLike } from '@/lib/search/leadSearch'

export type LeadSearchParams = { [key: string]: string | string[] | undefined }

export interface LeadFilterContext {
  searchParams: LeadSearchParams
  /** Members of the team in adv_team_id (null when no team filter). */
  teamMemberIds: string[] | null
  /** Workspace setting "hide rejected leads". */
  hideRejectedLeads: boolean
  /** CEO / vice CEO still see rejected leads. */
  isCeoOrViceCeo: boolean
}

/** Columns the list may be sorted by (the sort field comes from the URL). */
export const SORTABLE_LEAD_COLUMNS = new Set([
  'created_at', 'updated_at', 'lead_name', 'unified_phone', 'lead_status', 'lead_source', 'last_contact_date', 'owner_id',
])

const FIELD_RE = /^[A-Za-z0-9_]{1,64}$/
const param = (p: LeadSearchParams, key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '')

export function leadSort(p: LeadSearchParams): { column: string; ascending: boolean } {
  const field = param(p, 'sortField') || 'created_at'
  return { column: SORTABLE_LEAD_COLUMNS.has(field) ? field : 'created_at', ascending: param(p, 'sortDir') === 'asc' }
}

export function applyLeadFilters(q: any, ctx: LeadFilterContext, opts: { skipStatus?: boolean; skipUnread?: boolean } = {}) {
  const { searchParams, teamMemberIds, hideRejectedLeads, isCeoOrViceCeo } = ctx
  let base = q.is('deleted_at', null)

  // Name or phone. Phone input ("+963 932-745", Arabic digits, …) is reduced
  // to digits like stored numbers; all user text is escaped for PostgREST/ILIKE.
  const searchFilter = buildLeadSearchOrFilter(param(searchParams, 'search'))
  if (searchFilter) base = base.or(searchFilter)

  const statusFilter = param(searchParams, 'status') || 'ALL'
  if (!opts.skipStatus && statusFilter !== 'ALL') base = base.eq('lead_status', statusFilter)

  if (!opts.skipUnread && searchParams.unread === 'true') base = base.eq('is_read', false)

  const transferDate = param(searchParams, 'transfer_date')
  if (transferDate) {
    base = base.gte('updated_at', `${transferDate}T00:00:00Z`).lte('updated_at', `${transferDate}T23:59:59Z`)
  }

  // Advanced filters
  for (const key of Object.keys(searchParams)) {
    if (!key.startsWith('adv_')) continue
    const fieldName = key.replace('adv_', '')
    // Field names come from the URL: only plain identifiers reach the query.
    if (!FIELD_RE.test(fieldName)) continue
    const val = param(searchParams, key)
    if (!val) continue

    if (fieldName === 'lead_source') {
      base = base.eq('lead_source', val)
    } else if (fieldName === 'team_id') {
      base = teamMemberIds && teamMemberIds.length > 0
        ? base.in('owner_id', teamMemberIds)
        : base.eq('owner_id', '00000000-0000-0000-0000-000000000000')
    } else if (fieldName === 'owner_id') {
      base = base.eq('owner_id', val)
    } else if (fieldName === 'created_at' || fieldName === 'updated_at' || fieldName === 'last_contact_date') {
      base = base.gte(fieldName, `${val}T00:00:00Z`).lte(fieldName, `${val}T23:59:59Z`)
    } else if (fieldName === 'account_type') {
      if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
        base = base.or('custom_data->>account_type.ilike.حساب حقيقي%,lead_status.ilike.%حساب حقيقي%')
      } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
        base = base.or('custom_data->>account_type.ilike.حساب تجريبي%,lead_status.ilike.%حساب تجريبي%')
      } else {
        base = base.ilike(`custom_data->>${fieldName}`, `${escapeLike(val)}%`)
      }
    } else if (fieldName === 'lead_status') {
      if (val === 'null') {
        base = base.is('lead_status', null)
      } else if (val === 'حساب حقيقي' || val === 'تم فتح حساب حقيقي') {
        base = base.or('lead_status.ilike.%حساب حقيقي%,custom_data->>account_type.ilike.حساب حقيقي%')
      } else if (val === 'حساب تجريبي' || val === 'تم فتح حساب تجريبي') {
        base = base.or('lead_status.ilike.%حساب تجريبي%,custom_data->>account_type.ilike.حساب تجريبي%')
      } else {
        base = base.eq('lead_status', val)
      }
    } else {
      base = base.ilike(`custom_data->>${fieldName}`, `${escapeLike(val)}%`)
    }
  }

  // Hide rejected leads if the setting is on and the user is not CEO / vice CEO
  if (hideRejectedLeads && !isCeoOrViceCeo) base = base.neq('lead_status', 'مرفوض')

  return base
}

/** Team members for adv_team_id (null when no team filter). */
export async function resolveTeamMembers(supabase: any, searchParams: LeadSearchParams): Promise<string[] | null> {
  const teamId = param(searchParams, 'adv_team_id')
  if (!teamId) return null
  const { data } = await supabase.from('profiles').select('id').eq('team_id', teamId)
  return ((data || []) as Array<{ id: string }>).map((p) => p.id)
}
