'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import {
  MAX_WIDGETS,
  canViewReports,
  computeDashboardData,
  type ChartConfig,
  type ChartOperation,
  type DateFilter,
  type DynamicChartResult,
  type OwnerFilter,
} from '@/lib/reports/dashboard'

export type { ChartConfig, ChartDataPoint, ChartOperation, DateFilter, DynamicChartResult, OwnerFilter } from '@/lib/reports/dashboard'

/**
 * Data for one widget (manual refresh / newly added widget).
 * Kept with its original signature; the work is shared with the page.
 */
export async function generateDynamicChartData(
  tableName: string,
  xAxisColumn: string,
  yAxisColumn: string,
  operation: ChartOperation,
  options?: {
    subGroupByColumn?: string
    dateFilter?: DateFilter
    dateColumn?: string
    ownerFilter?: OwnerFilter
    ownerIds?: string[]
  }
): Promise<DynamicChartResult> {
  if (tableName !== 'leads') {
    return { success: false, error: 'التقارير الديناميكية مدعومة لجدول العملاء فقط.' }
  }
  const results = await generateDashboardData([{
    id: 'single',
    title: '',
    type: 'BAR',
    xAxis: xAxisColumn,
    yAxis: yAxisColumn,
    operation,
    ...options,
  }])
  return results.single ?? { success: false, error: 'تعذّر جلب البيانات.' }
}

/**
 * Data for several widgets in ONE request: auth and the view_reports check
 * run once, then every widget is queried in parallel.
 */
export async function generateDashboardData(configs: ChartConfig[]): Promise<Record<string, DynamicChartResult>> {
  const list = Array.isArray(configs) ? configs.slice(0, MAX_WIDGETS) : []
  const fail = (error: string) => Object.fromEntries(list.map((c) => [c.id, { success: false as const, error }]))

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('غير مصرح.')
  if (!(await canViewReports(supabase, user.id))) return fail('غير مصرح لعرض التقارير.')

  return computeDashboardData(supabase, user.id, list)
}

export async function debugPermissions() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()
  const { data: scopeAll } = await (supabase.rpc as any)('has_permission', { req_permission: 'scope_all' })
  const { data: viewAll } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_all_clients' })
  const { data: viewReports } = await (supabase.rpc as any)('has_permission', { req_permission: 'view_reports' })
  const { data: scopeIds } = await (supabase.rpc as any)('get_users_in_my_scope', { p_user_id: user.id })
  
  return {
    profile,
    scopeAll,
    viewAll,
    viewReports,
    scopeIds
  }
}

import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { getTenantAdmin } from '@/lib/supabase/tenant'

export async function saveDashboardConfig(configs: any[]) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Unauthorized' }

  // Bypass RLS because standard users no longer have UPDATE permission on the profiles table
  const adminClient = (await getTenantAdmin()).admin as any

  const { error } = await adminClient
    .from('profiles')
    .update({ dashboard_config: configs })
    .eq('id', user.id)

  if (error) {
    console.error('Failed to save dashboard config:', error)
    return { success: false, error: 'Failed to save config' }
  }

  revalidatePath('/reports')
  return { success: true }
}
