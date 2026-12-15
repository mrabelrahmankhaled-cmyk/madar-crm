import { createClient } from '@/lib/supabase/server'
import PersonalSettingsForm from './PersonalSettingsForm'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

export const metadata = {
  title: 'الإعدادات الشخصية',
}

export default async function PersonalSettingsPage() {
  const supabase = createClient()
  
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await (supabase
    .from('profiles') as unknown as {
      select: (cols: string) => { eq: (col: string, val: string) => { single: () => Promise<{ data: { full_name: string } | null }> } }
    })
    .select('full_name')
    .eq('id', user.id)
    .single()

  return (
    <div className="w-full max-w-2xl mx-auto p-6 lg:p-10" dir="rtl">
      <div className="mb-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-500 mb-2">
          <Link prefetch={false} href="/settings" className="hover:text-ink transition">الإعدادات</Link>
          <ChevronRight size={12} className="rotate-180" />
          <span className="text-zinc-700">الإعدادات الشخصية</span>
        </nav>
        <h1 className="text-2xl font-bold text-ink">الإعدادات الشخصية</h1>
        <p className="mt-1 text-sm text-muted">تحديث معلومات الحساب الخاصة بك وكلمة المرور.</p>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-6">
        <PersonalSettingsForm
          initialName={profile?.full_name || ''}
          email={user.email || ''}
        />
      </div>
    </div>
  )
}
