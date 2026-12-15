'use server'

import { containsPattern } from '@/lib/search/leadSearch'
import { createClient } from '@/lib/supabase/server'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export type AuditLogFilter = {
  tableName?: string
  action?: string
  userName?: string
  date?: string
  limit?: number
  offset?: number
}

async function checkViewAuditStatus() {
  const supabase = createClient() as any
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  // Primary check: granular permission
  const { data, error } = await supabase.rpc('has_permission', { req_permission: 'view_audit_logs' })
  if (!error && data) return true

  // Fallback: legacy ADMIN role
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return profile?.role === 'ADMIN'
}

export async function fetchAuditLogs(filters: AuditLogFilter = {}) {
  // 1. Verify permission using the user's session (anon client)
  const hasPerm = await checkViewAuditStatus()
  if (!hasPerm) {
    return { success: false, error: 'Unauthorized: Missing view_audit_logs permission.', data: [], count: 0 }
  }

  // 2. Fetch data using admin client to bypass RLS on sys_audit_logs
  //    (permission is already verified above at the app layer)
  const admin = (await getTenantAdmin()).admin as any
  const limit = filters.limit || 50
  const offset = filters.offset || 0

  let query = admin
    .from('sys_audit_logs')
    .select('*', { count: 'exact' })

  if (filters.tableName) {
    query = query.eq('table_name', filters.tableName)
  }
  if (filters.action) {
    query = query.eq('action', filters.action)
  }
  if (filters.userName) {
    const pattern = containsPattern(filters.userName)
    if (pattern) query = query.ilike('user_name', pattern)
  }
  if (filters.date) {
    const startOfDay = new Date(filters.date)
    startOfDay.setUTCHours(0, 0, 0, 0)
    
    const endOfDay = new Date(filters.date)
    endOfDay.setUTCHours(23, 59, 59, 999)

    query = query.gte('created_at', startOfDay.toISOString())
                 .lt('created_at', endOfDay.toISOString())
  }

  query = query.order('created_at', { ascending: false })
  query = query.range(offset, offset + limit - 1)

  const { data, error, count } = await query

  if (error) {
    console.error('[fetchAuditLogs] Error:', error.message)
    return { success: false, error: `Failed to fetch audit logs: ${error.message}`, data: [], count: 0 }
  }

  return { success: true, data: data || [], count: count || 0 }
}
