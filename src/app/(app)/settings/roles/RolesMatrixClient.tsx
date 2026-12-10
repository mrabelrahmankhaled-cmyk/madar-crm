'use client'

import { useState, useTransition } from 'react'
import { ShieldCheck, ChevronDown, Check } from 'lucide-react'
import { toggleRolePermission, updateRoleScope } from '@/app/actions/permissions'
import type { DbRole, DbPermission, DbRolePermission } from './page'

interface Props {
  initialRoles: DbRole[]
  initialPermissions: DbPermission[]
  initialRolePermissions: DbRolePermission[]
}

const SCOPE_LEVELS = [
  { value: 'ALL', label: 'الكل (All Data)' },
  { value: 'COUNTRY', label: 'الدولة (Country Data)' },
  { value: 'BRANCH', label: 'الفرع (Branch Data)' },
  { value: 'TEAM', label: 'الفريق (Team Data)' },
  { value: 'OWN', label: 'الخاصة فقط (Own Data)' },
]

export default function RolesMatrixClient({ initialRoles, initialPermissions, initialRolePermissions }: Props) {
  const [roles, setRoles] = useState<DbRole[]>(initialRoles)
  const [rolePerms, setRolePerms] = useState<DbRolePermission[]>(initialRolePermissions)
  const [isPending, startTransition] = useTransition()

  const hasPermission = (roleId: string, permissionId: string) => {
    return rolePerms.some(rp => rp.role_id === roleId && rp.permission_id === permissionId)
  }

  const handleToggle = (roleId: string, permissionId: string) => {
    const isGranted = hasPermission(roleId, permissionId)
    const nextState = !isGranted

    // Optimistic Update
    if (nextState) {
      setRolePerms(prev => [...prev, { role_id: roleId, permission_id: permissionId }])
    } else {
      setRolePerms(prev => prev.filter(rp => !(rp.role_id === roleId && rp.permission_id === permissionId)))
    }

    startTransition(async () => {
      const res = await toggleRolePermission(roleId, permissionId, nextState)
      if (!res.success) {
        alert(res.error)
        setRolePerms(initialRolePermissions) // Revert
      }
    })
  }

  const handleScopeChange = (roleId: string, newScope: string) => {
    // Optimistic UI
    setRoles(prev => prev.map(r => r.id === roleId ? { ...r, scope_level: newScope } : r))

    startTransition(async () => {
      const res = await updateRoleScope(roleId, newScope)
      if (!res.success) {
        alert(res.error)
        setRoles(initialRoles) // Revert
      }
    })
  }

  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-7xl">
        
        {/* Header */}
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-fuchsia-500/15 ring-1 ring-fuchsia-500/30">
              <ShieldCheck size={24} className="text-fuchsia-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">مصفوفة الصلاحيات (Roles & Permissions Matrix)</h1>
              <p className="text-sm text-muted">تكوين صلاحيات النظام ومستوى رؤية البيانات لكل دور وظيفي</p>
            </div>
          </div>
        </header>

        {/* Global Loading Overlay */}
        {isPending && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/50 backdrop-blur-sm">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-fuchsia-500 border-t-transparent" />
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-xl pb-4">
          <table className="w-full text-start text-sm text-zinc-700 min-w-[800px]">
            <thead className="bg-canvas/80 text-xs font-semibold text-muted border-b border-line sticky top-0 z-10">
              <tr>
                <th className="px-6 py-6 text-start w-64 border-e border-line bg-canvas sticky start-0 z-20 shadow-[4px_0_12px_rgba(0,0,0,0.2)]">
                  الصلاحية (Permission)
                </th>
                {roles.map(role => (
                  <th key={role.id} className="px-4 py-4 text-center min-w-[160px] align-top">
                    <div className="font-bold text-ink mb-3 text-sm">{role.name}</div>
                    <div className="relative inline-block w-full">
                      <select
                        value={role.scope_level}
                        onChange={(e) => handleScopeChange(role.id, e.target.value)}
                        disabled={isPending}
                        className="w-full appearance-none rounded-lg border border-line bg-surface px-3 py-1.5 pe-8 text-[11px] font-semibold text-fuchsia-700 outline-none focus:border-fuchsia-500"
                      >
                        {SCOPE_LEVELS.map(s => (
                          <option key={s.value} value={s.value}>{s.label}</option>
                        ))}
                      </select>
                      <ChevronDown size={12} className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 opacity-60 text-fuchsia-700" />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {initialPermissions.map(perm => (
                <tr key={perm.id} className="transition-colors hover:bg-zinc-50">
                  <td className="px-6 py-4 border-e border-line bg-surface/50 sticky start-0 z-10 shadow-[4px_0_12px_rgba(0,0,0,0.1)]">
                    <div className="font-semibold text-ink">{perm.name}</div>
                    {perm.description && (
                      <div className="text-[10px] text-zinc-500 mt-1 max-w-[200px] leading-relaxed">
                        {perm.description}
                      </div>
                    )}
                  </td>
                  {roles.map(role => {
                    const granted = hasPermission(role.id, perm.id)
                    return (
                      <td key={`${perm.id}-${role.id}`} className="px-4 py-4 text-center">
                        <label className="relative flex items-center justify-center cursor-pointer group">
                          <input
                            type="checkbox"
                            checked={granted}
                            onChange={() => handleToggle(role.id, perm.id)}
                            disabled={isPending}
                            className="peer sr-only"
                          />
                          <div className={`h-6 w-6 rounded border flex items-center justify-center transition-all ${
                            granted 
                              ? 'bg-fuchsia-500 border-fuchsia-500 text-white' 
                              : 'bg-canvas border-line text-transparent group-hover:border-zinc-300'
                          }`}>
                            <Check size={14} className="stroke-[3]" />
                          </div>
                        </label>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  )
}
