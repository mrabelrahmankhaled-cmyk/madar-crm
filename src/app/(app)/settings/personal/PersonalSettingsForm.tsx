'use client'

import { useState, useTransition } from 'react'
import { updatePersonalSettings } from '@/app/actions/settings'
import { Loader2, CheckCircle2 } from 'lucide-react'

export default function PersonalSettingsForm({
  initialName,
  email,
}: {
  initialName: string
  email: string
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(formData: FormData) {
    setError(null)
    setSuccess(false)
    const fullName = formData.get('fullName') as string
    const password = formData.get('password') as string

    if (!fullName) {
      setError('الاسم بالكامل مطلوب')
      return
    }

    startTransition(async () => {
      const res = await updatePersonalSettings({ fullName, password })
      if (res.success) {
        setSuccess(true)
      } else {
        setError(res.error || 'حدث خطأ ما')
      }
    })
  }

  return (
    <form action={handleSubmit} className="space-y-5">
      {error && (
        <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-700 border border-red-500/20">
          {error}
        </div>
      )}
      
      {success && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 border border-emerald-500/20">
          <CheckCircle2 size={16} />
          تم التحديث بنجاح
        </div>
      )}

      <div className="space-y-2">
        <label className="text-sm font-medium text-zinc-700">الاسم بالكامل</label>
        <input
          name="fullName"
          type="text"
          defaultValue={initialName}
          required
          className="w-full rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm text-ink placeholder-zinc-400 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="أدخل اسمك"
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-zinc-700">البريد الإلكتروني</label>
        <input
          type="email"
          defaultValue={email}
          disabled
          className="w-full rounded-xl border border-line bg-canvas/50 px-4 py-2.5 text-sm text-zinc-500 cursor-not-allowed opacity-70"
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium text-zinc-700">كلمة المرور الجديدة</label>
        <input
          name="password"
          type="password"
          className="w-full rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm text-ink placeholder-zinc-400 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          placeholder="اتركه فارغاً إذا لم ترغب بتغييره"
          minLength={6}
        />
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={isPending}
          className="flex items-center justify-center gap-2 w-full sm:w-auto rounded-xl bg-primary-solid px-6 py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-50"
        >
          {isPending && <Loader2 size={16} className="animate-spin" />}
          حفظ التغييرات
        </button>
      </div>
    </form>
  )
}
