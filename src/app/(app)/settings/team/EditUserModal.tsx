'use client'

import { useState, useEffect } from 'react'
import { X, Loader2, UserCog, KeyRound, Shield, Eye, EyeOff } from 'lucide-react'
import { updateUserDetails } from '@/app/actions/team'
import type { TeamMember, DbRole, DbCountry, DbBranch, DbTeam } from './page'

interface Props {
  isOpen: boolean
  onClose: () => void
  user: TeamMember | null
  roles: DbRole[]
  countries: DbCountry[]
  branches: DbBranch[]
  teams: DbTeam[]
  onUpdated: (userId: string, updatedData: {
    fullName: string
    dynamicRoleId: string | null
    countryId: string | null
    branchId: string | null
    teamId: string | null
    passwordUpdated?: boolean
  }) => void
}

export default function EditUserModal({ 
  isOpen, 
  onClose, 
  user, 
  roles,
  countries,
  branches,
  teams,
  onUpdated 
}: Props) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [dynamicRoleId, setDynamicRoleId] = useState('')
  const [countryId, setCountryId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [teamId, setTeamId] = useState('')

  useEffect(() => {
    if (user) {
      // Derive country/branch from team_id or branch_id when explicit fields are null
      const currentTeam = teams.find(t => t.id === user.team_id)
      const currentBranch = branches.find(b => b.id === (user.branch_id || currentTeam?.branch_id))
      const derivedCountryId = user.country_id || currentBranch?.country_id || ''
      const derivedBranchId = currentBranch?.id || ''

      setFullName(user.full_name || '')
      setPassword('')
      setShowPassword(false)
      setDynamicRoleId(user.dynamic_role_id || '')
      setCountryId(derivedCountryId)
      setBranchId(derivedBranchId)
      setTeamId(user.team_id || '')
      setError(null)
    }
  }, [user, branches, teams])

  if (!isOpen || !user) return null

  const selectedRole = roles.find(r => r.id === dynamicRoleId)
  const scope = selectedRole?.scope_level ?? null

  const filteredBranches = branches.filter(b => b.country_id === countryId)
  const filteredTeams = teams.filter(t => t.branch_id === branchId)

  const handleRoleChange = (roleId: string) => {
    setDynamicRoleId(roleId)
    const newRole = roles.find(r => r.id === roleId)
    const newScope = newRole?.scope_level ?? null

    if (newScope === 'ALL') {
      setCountryId('')
      setBranchId('')
      setTeamId('')
    } else if (newScope === 'COUNTRY') {
      setBranchId('')
      setTeamId('')
    } else if (newScope === 'BRANCH') {
      setTeamId('')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!fullName.trim()) {
      setError('الاسم بالكامل مطلوب.')
      return
    }

    const trimmedPassword = password.trim()
    if (trimmedPassword && trimmedPassword.length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.')
      return
    }

    setIsSubmitting(true)
    setError(null)

    const payloadCountryId = (scope === 'COUNTRY') ? countryId || null : (scope === 'ALL' ? null : countryId || null)
    const payloadBranchId = (scope === 'BRANCH') ? branchId || null : (scope === 'ALL' || scope === 'COUNTRY' ? null : branchId || null)
    const payloadTeamId = (scope !== 'ALL' && scope !== 'COUNTRY' && scope !== 'BRANCH') ? teamId || null : null

    try {
      const res = await updateUserDetails(user.id, {
        fullName: fullName.trim(),
        dynamicRoleId: dynamicRoleId || null,
        password: trimmedPassword || undefined,
        countryId: payloadCountryId,
        branchId: payloadBranchId,
        teamId: payloadTeamId,
      })

      if (res?.success) {
        onUpdated(user.id, {
          fullName: fullName.trim(),
          dynamicRoleId: dynamicRoleId || null,
          countryId: payloadCountryId,
          branchId: payloadBranchId,
          teamId: payloadTeamId,
          passwordUpdated: Boolean(trimmedPassword),
        })
        onClose()
      } else {
        setError(res?.error || 'حدث خطأ غير متوقع أثناء حفظ التعديلات.')
      }
    } catch (err: any) {
      console.error('[EditUserModal] submit error:', err)
      setError(err?.message || 'تعذر الاتصال بالخادم، يرجى إعادة تحميل الصفحة والمحاولة مرة أخرى.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 p-4">
        <div className="flex max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl">
          {/* Header */}
          <div className="flex flex-none items-center justify-between border-b border-line bg-surface/50 px-6 py-4">
            <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
              <UserCog size={18} className="text-primary-ink" />
              تعديل بيانات الموظف
            </h3>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted transition hover:bg-zinc-50 hover:text-ink">
              <X size={20} />
            </button>
          </div>

          {/* Form Body */}
          <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-white/10 space-y-5">
            {/* Full Name */}
            <div>
              <label className="mb-2 block text-sm font-medium text-zinc-700">الاسم بالكامل</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                placeholder="محمد أحمد"
              />
            </div>

            {/* Email (Readonly) */}
            <div>
              <label className="mb-2 block text-sm font-medium text-zinc-700">البريد الإلكتروني</label>
              <input
                type="text"
                value={user.email}
                readOnly
                disabled
                dir="ltr"
                className="w-full rounded-xl border border-line bg-surface/50 px-4 py-2.5 text-sm text-zinc-500 cursor-not-allowed"
              />
              <p className="mt-1 text-xs text-zinc-500">لا يمكن تعديل البريد الإلكتروني من هنا.</p>
            </div>

            {/* Password (Optional) */}
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-sm font-medium text-zinc-700">
                <KeyRound size={15} className="text-primary-ink" />
                كلمة المرور الجديدة (اختياري)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-line bg-surface py-2.5 ps-4 pe-10 text-sm text-ink text-left focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                  placeholder="اتركه فارغاً لعدم التغيير"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  tabIndex={-1}
                  className="absolute inset-y-0 end-0 flex items-center px-3 text-muted hover:text-ink"
                  title={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-zinc-500">اتركه فارغاً إذا كنت لا ترغب بتغيير كلمة المرور، أو أدخل 6 أحرف كحد أدنى للتغيير.</p>
            </div>

            {/* Dynamic Role */}
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-sm font-medium text-zinc-700">
                <Shield size={15} className="text-primary-ink" />
                الدور الوظيفي والصلاحية
              </label>
              <select
                value={dynamicRoleId}
                onChange={(e) => handleRoleChange(e.target.value)}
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

            {/* Country Dropdown if scope requires */}
            {scope !== 'ALL' && (
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الدولة التابع لها
                </label>
                <select
                  value={countryId}
                  onChange={(e) => {
                    setCountryId(e.target.value)
                    setBranchId('')
                    setTeamId('')
                  }}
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

            {/* Branch Dropdown if scope requires */}
            {(scope !== 'ALL' && scope !== 'COUNTRY') && (
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الفرع التابع له
                </label>
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value)
                    setTeamId('')
                  }}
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

            {/* Team Dropdown if scope requires */}
            {(scope !== 'ALL' && scope !== 'COUNTRY' && scope !== 'BRANCH') && (
              <div>
                <label className="mb-2 block text-sm font-medium text-zinc-700">
                  الفريق التابع له
                </label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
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

            {/* Sticky Footer with Error + Actions (always visible) */}
            <div className="flex-none border-t border-line bg-surface/50 px-6 py-4 space-y-3">
              {error && (
                <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-700">
                  {error}
                </div>
              )}
              <div className="flex items-center justify-end gap-3">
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
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : 'حفظ التعديلات'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}