'use client'

import { useState } from 'react'
import Link from 'next/link'
import { X, Loader2, UserPlus } from 'lucide-react'
import { createUser } from '@/app/actions/users'
import type { DbRole, DbTeam, DbCountry, DbBranch } from './page'

interface CreateUserModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  roles: DbRole[]
  countries: DbCountry[]
  branches: DbBranch[]
  teams: DbTeam[]
}

export default function CreateUserModal({
  isOpen,
  onClose,
  onSuccess,
  roles,
  countries,
  branches,
  teams
}: CreateUserModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSeatLimit, setIsSeatLimit] = useState(false)

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    dynamic_role_id: '',
    country_id: '',
    branch_id: '',
    team_id: '',
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSeatLimit(false)

    if (formData.password.length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.')
      return
    }

    setIsSubmitting(true)

    const role = roles.find(r => r.id === formData.dynamic_role_id)
    const scope = role?.scope_level ?? null

    const res = await createUser({
      fullName: formData.fullName,
      email: formData.email,
      password: formData.password,
      dynamic_role_id: formData.dynamic_role_id || undefined,
      country_id: (scope === 'COUNTRY') ? formData.country_id || undefined : undefined,
      branch_id: (scope === 'BRANCH') ? formData.branch_id || undefined : undefined,
      team_id: (scope !== 'ALL' && scope !== 'COUNTRY' && scope !== 'BRANCH') ? formData.team_id || undefined : undefined
    })
    
    setIsSubmitting(false)

    if (res.success) {
      // Reset form
      setFormData({
        fullName: '',
        email: '',
        password: '',
        dynamic_role_id: '',
        country_id: '',
        branch_id: '',
        team_id: '',
      })
      onSuccess()
    } else {
      setError(res.error || 'حدث خطأ أثناء إضافة المستخدم.')
      setIsSeatLimit((res as any).code === 'SEAT_LIMIT')
    }
  }

  const selectedRole = roles.find(r => r.id === formData.dynamic_role_id)
  const scope = selectedRole?.scope_level ?? null

  const filteredBranches = branches.filter(b => b.country_id === formData.country_id)
  const filteredTeams = teams.filter(t => t.branch_id === formData.branch_id)

  return (
    <>
      <div 
        className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 p-4">
        <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl">
          {/* Header */}
          <div className="flex flex-none items-center justify-between border-b border-line bg-surface/50 px-6 py-4">
            <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
              <UserPlus size={18} className="text-primary-ink" />
              إضافة مستخدم جديد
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
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-white/10">
            {error && (
              <div className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm font-medium text-red-700">
                {error}
                {isSeatLimit && (
                  <Link prefetch={false}
                    href="/billing"
                    className="mt-3 inline-block rounded-lg bg-primary-solid px-4 py-1.5 text-xs font-bold text-white"
                  >
                    ترقية الباقة
                  </Link>
                )}
              </div>
            )}

            <div className="space-y-5">
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الاسم بالكامل
                </label>
                <input
                  type="text"
                  required
                  value={formData.fullName}
                  onChange={(e) =>
                    setFormData({ ...formData, fullName: e.target.value })
                  }
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  placeholder="محمد أحمد"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  البريد الإلكتروني
                </label>
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink text-left focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  placeholder="user@example.com"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  كلمة المرور
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink text-left focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  placeholder="******"
                  dir="ltr"
                />
                <p className="mt-1.5 text-xs text-zinc-500">6 أحرف كحد أدنى</p>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الدور الوظيفي
                </label>
                <select
                  value={formData.dynamic_role_id}
                  onChange={(e) => {
                    const roleId = e.target.value
                    const newRole = roles.find(r => r.id === roleId)
                    const newScope = newRole?.scope_level ?? null

                    setFormData(prev => ({
                      ...prev,
                      dynamic_role_id: roleId,
                      country_id: newScope === 'ALL' ? '' : prev.country_id,
                      branch_id: (newScope === 'ALL' || newScope === 'COUNTRY') ? '' : prev.branch_id,
                      team_id: (newScope === 'ALL' || newScope === 'COUNTRY' || newScope === 'BRANCH') ? '' : prev.team_id,
                    }))
                  }}
                  className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                >
                  <option value="">بدون دور</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Country Dropdown */}
              {scope !== 'ALL' && (
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">
                    الدولة التابع لها
                  </label>
                  <select
                    value={formData.country_id}
                    onChange={(e) =>
                      setFormData({ ...formData, country_id: e.target.value, branch_id: '', team_id: '' })
                    }
                    className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  >
                    <option value="">بدون دولة</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Branch Dropdown */}
              {(scope !== 'ALL' && scope !== 'COUNTRY') && (
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">
                    الفرع التابع له
                  </label>
                  <select
                    value={formData.branch_id}
                    onChange={(e) =>
                      setFormData({ ...formData, branch_id: e.target.value, team_id: '' })
                    }
                    className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  >
                    <option value="">بدون فرع</option>
                    {filteredBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Team Dropdown */}
              {(scope !== 'ALL' && scope !== 'COUNTRY' && scope !== 'BRANCH') && (
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-700">
                    الفريق التابع له
                  </label>
                  <select
                    value={formData.team_id}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        team_id: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  >
                    <option value="">بدون فريق</option>
                    {filteredTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="mt-8 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-line bg-transparent px-5 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex min-w-[120px] items-center justify-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  'إضافة المستخدم'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}
