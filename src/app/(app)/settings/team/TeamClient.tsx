'use client'

import { useState, useTransition } from 'react'
import { ShieldAlert, ChevronDown, KeyRound, Pencil, Trash2, CheckCircle2 } from 'lucide-react'
import { updateUserAssignment, toggleUserStatus, updateUserScopeAssignment } from '@/app/actions/team'
import { deleteUser } from '@/app/actions/users'
import UserOverridesModal from './UserOverridesModal'
import EditUserModal from './EditUserModal'
import CreateUserModal from './CreateUserModal'
import SeatLimitDialog from '@/components/billing/SeatLimitDialog'
import type { TeamMember, DbRole, DbCountry, DbBranch, DbTeam, DbPermission, DbRolePermission } from './page'

interface Props {
  initialTeam: TeamMember[]
  roles: DbRole[]
  countries: DbCountry[]
  branches: DbBranch[]
  teams: DbTeam[]
  permissions: DbPermission[]
  rolePermissions: DbRolePermission[]
  seatInfo?: { used: number; limit: number; isTenantAdmin: boolean } | null
}

// ---------- Cascading Org Selector ----------
interface CascadingProps {
  member: TeamMember
  scope: string | null
  countries: DbCountry[]
  branches: DbBranch[]
  teams: DbTeam[]
  isPending: boolean
  onScopeAssign: (userId: string, scopeLevel: string, targetId: string) => void
}

function CascadingOrgSelector({ member, scope, countries, branches, teams, isPending, onScopeAssign }: CascadingProps) {
  // Derive current country/branch from member's explicit fields or fallback to deriving from team_id
  const currentTeam = teams.find(t => t.id === member.team_id)
  const currentBranch = branches.find(b => b.id === (member.branch_id || currentTeam?.branch_id))
  const currentCountryId = member.country_id || currentBranch?.country_id || ''
  const currentBranchId = currentBranch?.id || ''
  const currentTeamId = member.team_id || ''

  const [selCountry, setSelCountry] = useState(currentCountryId)
  const [selBranch, setSelBranch] = useState(currentBranchId)
  const [selTeam, setSelTeam] = useState(currentTeamId)

  const filteredBranches = branches.filter(b => b.country_id === selCountry)
  const filteredTeams = teams.filter(t => t.branch_id === selBranch)

  const handleCountryChange = (countryId: string) => {
    setSelCountry(countryId)
    setSelBranch('')
    setSelTeam('')
    if (scope === 'COUNTRY' && countryId) {
      onScopeAssign(member.id, 'COUNTRY', countryId)
    }
  }

  const handleBranchChange = (branchId: string) => {
    setSelBranch(branchId)
    setSelTeam('')
    if (scope === 'BRANCH' && branchId) {
      onScopeAssign(member.id, 'BRANCH', branchId)
    }
  }

  const handleTeamChange = (teamId: string) => {
    setSelTeam(teamId)
    onScopeAssign(member.id, 'TEAM', teamId)
  }

  const selectClass = (hasValue: boolean, color: string) =>
    'w-full appearance-none rounded-lg px-3 py-1.5 pe-6 text-xs font-semibold text-ink outline-none transition ' +
    (hasValue
      ? 'border ' + color + ' bg-canvas'
      : 'border border-line bg-canvas text-muted')

  return (
    <div className="flex flex-col gap-1.5 min-w-[180px]">
      {scope === 'ALL' && (
        <div className="rounded-lg bg-zinc-50 px-3 py-2 text-center text-xs font-semibold text-muted">
          نطاق كامل (All Data)
        </div>
      )}

      {/* Country */}
      {scope !== 'ALL' && (
      <div className="relative">
        <select
          value={selCountry}
          onChange={e => handleCountryChange(e.target.value)}
          disabled={isPending}
          className={selectClass(!!selCountry, 'border-emerald-500/40 focus:border-emerald-500')}
        >
          <option value="">— اختر الدولة —</option>
          {countries.map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <ChevronDown size={11} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-muted" />
      </div>
      )}

      {/* Branch — shown when country is selected and scope is not COUNTRY */}
      {(scope !== 'ALL' && scope !== 'COUNTRY') && (
        <div className="relative">
          <select
            value={selBranch}
            onChange={e => handleBranchChange(e.target.value)}
            disabled={isPending || !selCountry}
            className={selectClass(!!selBranch, 'border-amber-500/40 focus:border-amber-500') + (!selCountry ? ' opacity-40 cursor-not-allowed' : '')}
          >
            <option value="">— اختر الفرع —</option>
            {filteredBranches.map(b => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <ChevronDown size={11} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-muted" />
        </div>
      )}

      {/* Team — shown when branch is selected and scope is not COUNTRY or BRANCH */}
      {(scope !== 'ALL' && scope !== 'COUNTRY' && scope !== 'BRANCH') && (
        <div className="relative">
          <select
            value={selTeam}
            onChange={e => handleTeamChange(e.target.value)}
            disabled={isPending || !selBranch}
            className={selectClass(!!selTeam, 'border-indigo-500/40 focus:border-indigo-500') + (!selBranch ? ' opacity-40 cursor-not-allowed' : '')}
          >
            <option value="">— اختر الفريق —</option>
            {filteredTeams.map(t => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <ChevronDown size={11} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-muted" />
        </div>
      )}
    </div>
  )
}

// ---------- Main Component ----------
export default function TeamClient({ initialTeam, roles, countries, branches, teams, permissions, rolePermissions, seatInfo }: Props) {
  const [team, setTeam] = useState<TeamMember[]>(initialTeam)
  const [isPending, startTransition] = useTransition()
  const [overrideUser, setOverrideUser] = useState<TeamMember | null>(null)
  const [editUser, setEditUser] = useState<TeamMember | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [isSeatLimitOpen, setIsSeatLimitOpen] = useState(false)
  const atSeatLimit = !!seatInfo && seatInfo.used >= seatInfo.limit
  const openCreate = () => (atSeatLimit ? setIsSeatLimitOpen(true) : setIsCreateModalOpen(true))
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(prev => (prev === msg ? null : prev)), 4000)
  }

  const getRoleScope = (roleId: string | null, legacyRole?: string): string | null => {
    if (roleId) {
      return roles.find(r => r.id === roleId)?.scope_level ?? null
    }
    if (legacyRole === 'ADMIN' || legacyRole === 'DATA_MANAGER') return 'ALL'
    if (legacyRole === 'COUNTRY_MANAGER') return 'COUNTRY'
    if (legacyRole === 'BRANCH_MANAGER') return 'BRANCH'
    if (legacyRole === 'SALES_REP') return 'TEAM'
    return null
  }

  const handleAssignmentChange = (userId: string, newRoleId: string) => {
    const newScope = getRoleScope(newRoleId)
    const member = team.find(m => m.id === userId)
    if (!member) return

    let newCountryId = member.country_id || null
    let newBranchId = member.branch_id || null
    let newTeamId = member.team_id || null

    if (newScope === 'ALL') {
      newCountryId = null
      newBranchId = null
      newTeamId = null
    } else if (newScope === 'COUNTRY') {
      newBranchId = null
      newTeamId = null
    } else if (newScope === 'BRANCH') {
      newTeamId = null
    }

    setTeam(prev => prev.map(m => m.id === userId ? {
      ...m,
      dynamic_role_id: newRoleId || null,
      country_id: newCountryId,
      branch_id: newBranchId,
      team_id: newTeamId
    } : m))

    startTransition(async () => {
      const res = await updateUserAssignment(userId, newRoleId || null, newCountryId, newBranchId, newTeamId)
      if (!res.success) { alert(res.error); setTeam(initialTeam) }
    })
  }

  const handleScopeAssignment = (userId: string, scopeLevel: string, targetId: string) => {
    startTransition(async () => {
      const res = await updateUserScopeAssignment(userId, scopeLevel, targetId)
      if (!res.success) {
        alert(res.error)
      } else {
        const payload = (res as any).payload
        setTeam(prev => prev.map(m => m.id === userId ? {
          ...m,
          country_id: payload.country_id,
          branch_id: payload.branch_id,
          team_id: payload.team_id
        } : m))
      }
    })
  }

  const handleStatusToggle = (userId: string, currentStatus: boolean) => {
    startTransition(async () => {
      const { success, error } = await toggleUserStatus(userId, !currentStatus)
      if (success) {
        setTeam(team.map(m => m.id === userId ? { ...m, is_active: !currentStatus } : m))
      } else {
        alert(error || 'Failed to update user status')
      }
    })
  }

  const handleDeleteUser = (userId: string) => {
    if (!window.confirm('هل أنت متأكد أنك تريد حذف هذا الموظف نهائياً؟ هذا الإجراء لا يمكن التراجع عنه.')) return
    
    startTransition(async () => {
      const { success, error } = await deleteUser(userId)
      if (success) {
        setTeam(team.filter(m => m.id !== userId))
      } else {
        alert(error || 'Failed to delete user')
      }
    })
  }

  const handleUserUpdated = (
    userId: string, 
    updatedData: {
      fullName: string
      dynamicRoleId: string | null
      countryId: string | null
      branchId: string | null
      teamId: string | null
      passwordUpdated?: boolean
    }
  ) => {
    setTeam(prev => prev.map(m => m.id === userId ? {
      ...m,
      full_name: updatedData.fullName,
      dynamic_role_id: updatedData.dynamicRoleId,
      country_id: updatedData.countryId,
      branch_id: updatedData.branchId,
      team_id: updatedData.teamId,
    } : m))
    setEditUser(null)
    showToast(
      updatedData.passwordUpdated
        ? `تم تحديث بيانات وكلمة مرور "${updatedData.fullName}" بنجاح.`
        : `تم تحديث بيانات "${updatedData.fullName}" بنجاح.`
    )
  }

  function getInitials(name: string) {
    return name.split(' ').slice(0, 2).map(n => n[0]?.toUpperCase() ?? '').join('')
  }

  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 ring-1 ring-indigo-500/30">
              <ShieldAlert size={24} className="text-indigo-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">ادارة فريق العمل والادوار</h1>
              <p className="text-sm text-muted">تخصيص الادوار، الفرق، والصلاحيات على مستوى الموظفين</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {seatInfo && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  atSeatLimit ? 'bg-red-500/15 text-red-700' : 'bg-zinc-100 text-zinc-700'
                }`}
                title="عدد المستخدمين النشطين / الحد الأقصى للباقة"
              >
                {seatInfo.used} / {seatInfo.limit} مستخدم
              </span>
            )}
            <button
              onClick={openCreate}
              className="rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-primary-solid-hover"
            >
              اضافة مستخدم
            </button>
          </div>
        </header>

        {isPending && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/50 backdrop-blur-sm">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          </div>
        )}

        {toastMessage && (
          <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-700">
            <CheckCircle2 size={18} className="shrink-0 text-emerald-700" />
            <span>{toastMessage}</span>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
          <table className="w-full text-start text-sm text-zinc-700">
            <thead className="border-b border-line bg-canvas/50 text-xs font-semibold text-muted">
              <tr>
                <th className="px-6 py-4 text-start">الموظف</th>
                <th className="px-6 py-4 text-start">الدور الوظيفي (Role)</th>
                <th className="px-6 py-4 text-start">نطاق العمل</th>
                <th className="px-6 py-4 text-center">الصلاحيات</th>
                <th className="px-6 py-4 text-center">تعديل</th>
                <th className="px-6 py-4 text-start">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {team.map((member) => (
                <tr key={member.id} className={'transition-colors hover:bg-zinc-50 ' + (!member.is_active ? 'opacity-50 grayscale' : '')}>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-sm font-bold text-indigo-700 ring-1 ring-indigo-500/30">
                        {getInitials(member.full_name)}
                      </div>
                      <div>
                        <div className="font-bold text-ink">{member.full_name}</div>
                        <div className="text-xs text-zinc-500">{member.email}</div>
                      </div>
                    </div>
                  </td>

                  <td className="px-6 py-4">
                    <div className="relative inline-block w-48">
                      <select
                        value={member.dynamic_role_id || ''}
                        onChange={(e) => handleAssignmentChange(member.id, e.target.value)}
                        disabled={isPending}
                        className="w-full appearance-none rounded-lg border border-line bg-canvas px-3 py-2 pe-8 text-xs font-semibold text-ink outline-none focus:border-indigo-500"
                      >
                        <option value="">بدون دور</option>
                        {roles.map(r => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 opacity-60 text-muted" />
                    </div>
                  </td>

                  <td className="px-6 py-4">
                    <CascadingOrgSelector
                      key={member.id + '-' + (member.team_id ?? 'none')}
                      member={member}
                      scope={getRoleScope(member.dynamic_role_id, member.role)}
                      countries={countries}
                      branches={branches}
                      teams={teams}
                      isPending={isPending}
                      onScopeAssign={handleScopeAssignment}
                    />
                  </td>

                  <td className="px-6 py-4 text-center">
                    <button
                      onClick={() => { const u = team.find(u => u.id === member.id); if (u) setOverrideUser(u) }}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-500/20"
                    >
                      <KeyRound size={14} />
                      الصلاحيات المخصصة
                    </button>
                  </td>

                  <td className="px-6 py-4 text-center">
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={() => { const u = team.find(u => u.id === member.id); if (u) setEditUser(u) }}
                        title="تعديل بيانات الموظف"
                        className="inline-flex items-center justify-center rounded-lg bg-zinc-50 p-2 text-muted transition hover:bg-indigo-500/20 hover:text-indigo-700"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteUser(member.id)}
                        title="حذف الموظف"
                        disabled={isPending}
                        className="inline-flex items-center justify-center rounded-lg bg-zinc-50 p-2 text-muted transition hover:bg-red-500/20 hover:text-red-700 disabled:opacity-50"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>

                  <td className="px-6 py-4">
                    <button
                      onClick={() => handleStatusToggle(member.id, member.is_active)}
                      disabled={isPending}
                      className={'relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ' + (member.is_active ? 'bg-emerald-500' : 'bg-zinc-400')}
                    >
                      <span className="sr-only">Toggle</span>
                      <span className={'absolute h-4 w-4 rounded-full bg-white transition-all ' + (member.is_active ? 'start-1' : 'end-1')} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {team.length === 0 && (
            <div className="p-8 text-center text-muted">لا يوجد مستخدمين لعرضهم</div>
          )}
        </div>
      </div>

      <UserOverridesModal
        isOpen={!!overrideUser}
        onClose={() => setOverrideUser(null)}
        user={overrideUser}
        permissions={permissions}
        rolePermissions={rolePermissions}
      />

      <EditUserModal
        isOpen={!!editUser}
        onClose={() => setEditUser(null)}
        user={editUser}
        roles={roles}
        countries={countries}
        branches={branches}
        teams={teams}
        onUpdated={handleUserUpdated}
      />

      <SeatLimitDialog
        isOpen={isSeatLimitOpen}
        onClose={() => setIsSeatLimitOpen(false)}
        used={seatInfo?.used ?? 0}
        limit={seatInfo?.limit ?? 0}
        canUpgrade={!!seatInfo?.isTenantAdmin}
      />

      <CreateUserModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={() => { setIsCreateModalOpen(false); window.location.reload() }}
        roles={roles}
        countries={countries}
        branches={branches}
        teams={teams}
      />
    </div>
  )
}
