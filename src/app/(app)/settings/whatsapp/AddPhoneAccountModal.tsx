'use client'

import { useState } from 'react'
import { X, Loader2, Phone } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { PhoneAccount } from './WhatsAppNumbersClient'

interface Props {
  isOpen: boolean
  onClose: () => void
  onSuccess: (newAccount: PhoneAccount) => void
}

const DEPARTMENTS = [
  'المبيعات',
  'خدمة العملاء',
  'الدعم الفني',
  'التسويق',
  'الإدارة',
  'الموارد البشرية',
]

export default function AddPhoneAccountModal({ isOpen, onClose, onSuccess }: Props) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({
    phone_number: '',
    display_name: '',
    department: '',
  })

  const supabase = createClient()

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // ── Client-side validation ──────────────────────────────────────────────
    const phoneRegex = /^\+?[1-9]\d{6,14}$/
    if (!phoneRegex.test(form.phone_number.replace(/\s/g, ''))) {
      setError('يرجى إدخال رقم هاتف صالح بتنسيق دولي (مثال: +201001234567)')
      return
    }

    if (form.display_name.trim().length < 2) {
      setError('يجب أن يكون الاسم المعروض أكثر من حرفين.')
      return
    }

    setIsSubmitting(true)

    // Normalize to E.164 — ensure starts with +
    const normalizedPhone = form.phone_number.startsWith('+')
      ? form.phone_number
      : `+${form.phone_number}`

    const { data, error: dbError } = await (supabase as any)
      .from('phone_accounts')
      .insert({
        phone_number: normalizedPhone.replace(/\s/g, ''),
        display_name: form.display_name.trim(),
        department: form.department || null,
        status: 'pending',
      })
      .select('id, phone_number, display_name, department, status, last_synced_at, created_at')
      .single()

    setIsSubmitting(false)

    if (dbError) {
      if (dbError.code === '23505') {
        setError('هذا الرقم مضاف بالفعل في النظام.')
      } else {
        setError(dbError.message || 'حدث خطأ أثناء الحفظ. يرجى المحاولة مرة أخرى.')
      }
      return
    }

    // Reset form and notify parent
    setForm({ phone_number: '', display_name: '', department: '' })
    onSuccess(data as PhoneAccount)
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 p-4">
        <div
          className="flex flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl"
          dir="rtl"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-line bg-surface/50 px-6 py-4">
            <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
              <Phone size={18} className="text-primary-ink" />
              إضافة رقم واتساب جديد
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-muted transition hover:bg-zinc-50 hover:text-ink"
            >
              <X size={20} />
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-6">
            {error && (
              <div className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700">
                {error}
              </div>
            )}

            <div className="space-y-5">
              {/* Phone number */}
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  رقم واتساب بيزنس
                  <span className="ms-1 text-red-700">*</span>
                </label>
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={form.phone_number}
                  onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                  placeholder="+201001234567"
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                />
                <p className="mt-1.5 text-xs text-zinc-500">
                  أدخل الرقم بالصيغة الدولية مع رمز الدولة (مثال: +20 للمصريين)
                </p>
              </div>

              {/* Display name */}
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الاسم التعريفي
                  <span className="ms-1 text-red-700">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.display_name}
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                  placeholder="مثال: مبيعات فرع القاهرة"
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                />
              </div>

              {/* Department */}
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  القسم (اختياري)
                </label>
                <select
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                >
                  <option value="">— بدون قسم —</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Info callout */}
            <div className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3">
              <p className="text-xs leading-relaxed text-amber-700/80">
                سيتم إضافة الرقم بحالة <strong className="text-amber-700">«في الانتظار»</strong>.
                لربط الجهاز، اضغط زر <strong>«ربط الجهاز»</strong> من القائمة لمسح رمز QR.
              </p>
            </div>

            {/* Actions */}
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-line px-5 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-w-[130px] items-center justify-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  'إضافة الرقم'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
