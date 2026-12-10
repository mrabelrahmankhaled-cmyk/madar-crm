import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCachedSystemFields } from '@/lib/services/systemFields'

export const revalidate = 3600 // Cache at route level for 1 hour

export async function GET(request: NextRequest) {
  // ── 1. Authentication check ───────────────────────────────────────────────
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // ── 2. Return cached system_fields ────────────────────────────────────────
  const fields = await getCachedSystemFields('LEADS')
  return NextResponse.json(fields)
}
