import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import BackupClient from './BackupClient'

export const metadata = {
  title: 'النسخ الاحتياطي',
  description: 'إصدار وتنزيل نسخ احتياطية لقاعدة البيانات.',
}

export default async function BackupPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Get user role
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single() as any


  if (profile?.role !== 'ADMIN') {
    return (
      <div className="flex h-64 items-center justify-center p-6 text-center">
        <p className="text-red-700 font-bold">عذراً، النسخ الاحتياطي متاح فقط لمدراء النظام.</p>
      </div>
    )
  }

  return <BackupClient />
}
