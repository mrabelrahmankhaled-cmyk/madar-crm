'use server'

import { createClient } from '@/lib/supabase/server'
import type { AppRole } from '@/types/database'

export async function exportLeadsData(searchParams: Record<string, string> = {}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  
  if (!user) {
    return { success: false, error: 'Unauthorized', data: [] }
  }

  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'export_excel' })
  if (!hasPerm) {
    return { success: false, error: 'Unauthorized to export bulk data', data: [] }
  }

  // Query leads based on RLS (already respected by supabase client)
  let query = supabase
    .from('leads')
    .select(`
      id,
      lead_name,
      unified_phone,
      lead_status,
      lead_source,
      last_contact_date,
      created_at,
      custom_data,
      profiles!leads_owner_id_fkey(full_name)
    `)
    .is('deleted_at', null)

  const search = searchParams.search || ''
  const statusFilter = searchParams.status || 'ALL'

  if (search.trim() !== '') {
    const q = `%${search.trim()}%`
    query = query.or(`lead_name.ilike.${q},unified_phone.ilike.${q}`)
  }

  if (statusFilter !== 'ALL') {
    query = query.eq('lead_status', statusFilter)
  }

  // Apply Advanced Filters
  for (const key of Object.keys(searchParams)) {
    if (key.startsWith('adv_')) {
      const fieldName = key.replace('adv_', '')
      const val = searchParams[key]
      if (!val) continue

      if (fieldName === 'lead_source') {
        query = query.eq('lead_source', val)
      } else if (fieldName === 'owner_id') {
        query = query.eq('owner_id', val)
      } else if (fieldName === 'created_at') {
        query = query.gte('created_at', `${val}T00:00:00Z`).lte('created_at', `${val}T23:59:59Z`)
      } else if (fieldName === 'last_contact_date') {
        query = query.gte('last_contact_date', `${val}T00:00:00Z`).lte('last_contact_date', `${val}T23:59:59Z`)
      } else if (fieldName === 'lead_status') {
        query = query.eq('lead_status', val)
      } else {
        query = query.ilike(`custom_data->>${fieldName}`, `${val}%`)
      }
    }
  }

  const sortField = searchParams.sortField || 'created_at'
  const sortDir = searchParams.sortDir || 'desc'

  if (sortField.startsWith('custom_')) {
    query = query.order('created_at', { ascending: sortDir === 'asc' })
  } else {
    query = query.order(sortField, { ascending: sortDir === 'asc' })
  }

  const { data: leads, error } = await query

  if (error) {
    console.error('[exportLeadsData] Error fetching leads:', error.message)
    return { success: false, error: 'Failed to fetch leads data', data: [] }
  }

  return { success: true, data: leads || [] }
}
