'use client'

import { useState, useEffect } from 'react'
import { X, Check, CheckCircle2, XCircle, AlertCircle } from 'lucide-react'
import { getUserPermissionOverrides, setUserPermissionOverride } from '@/app/actions/permissions'
import type { DbPermission, DbRolePermission, TeamMember } from './page'

interface Props {
  isOpen: boolean
  onClose: () => void
  user: TeamMember | null
  permissions: DbPermission[]
  rolePermissions: DbRolePermission[]
}

type OverrideState = 'INHERIT' | 'GRANT' | 'REVOKE'

export default function UserOverridesModal({ isOpen, onClose, user, permissions, rolePermissions }: Props) {
  const [overrides, setOverrides] = useState<Record<string, OverrideState>>({})
  const [loading, setLoading] = useState(false)

  // Fetch specific overrides when modal opens
  useEffect(() => {
    if (isOpen && user) {
      const fetchOverrides = async () => {
        setLoading(true)
        const res = await getUserPermissionOverrides(user.id)
        if (res.success && res.overrides) {
          const map: Record<string, OverrideState> = {}
          res.overrides.forEach((o: any) => {
            map[o.permission_id] = o.is_granted ? 'GRANT' : 'REVOKE'
          })
          setOverrides(map)
        }
        setLoading(false)
      }
      fetchOverrides()
    } else {
      setOverrides({})
    }
  }, [isOpen, user])

  if (!isOpen || !user) return null

  // Calculate base permissions from Role
  const basePermSet = new Set(
    rolePermissions
      .filter(rp => rp.role_id === user.dynamic_role_id)
      .map(rp => rp.permission_id)
  )

  const handleToggle = async (permissionId: string, newState: OverrideState) => {
    // Optimistic UI
    setOverrides(prev => {
      const next = { ...prev }
      if (newState === 'INHERIT') {
        delete next[permissionId]
      } else {
        next[permissionId] = newState
      }
      return next
    })

    const isGranted = newState === 'INHERIT' ? null : newState === 'GRANT'
    const res = await setUserPermissionOverride(user.id, permissionId, isGranted)
    
    if (!res.success) {
      alert(res.error)
      // Note: A robust app would revert to original state here, but we will just trust it for now.
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" dir="rtl">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-canvas/80 backdrop-blur-sm"
        onClick={onClose}
      />
      
      {/* Modal */}
      <div className="relative w-full max-w-3xl rounded-2xl border border-line bg-surface shadow-2xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-line p-6">
          <div>
            <h2 className="text-xl font-bold text-ink">صلاحيات مخصصة (User Overrides)</h2>
            <p className="mt-1 text-sm text-muted">
              استثناء صلاحيات محددة للموظف <span className="font-bold text-indigo-700">{user.full_name}</span> بغض النظر عن دوره الأساسي.
            </p>
          </div>
          <button 
            onClick={onClose}
            className="rounded-xl p-2 text-muted hover:bg-zinc-50 hover:text-ink transition"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="flex justify-center p-12">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
            </div>
          ) : (
            <div className="space-y-4">
              {permissions.map(perm => {
                const isBaseGranted = basePermSet.has(perm.id)
                const override = overrides[perm.id] || 'INHERIT'
                
                // Effective status
                let isEffectivelyGranted = isBaseGranted
                if (override === 'GRANT') isEffectivelyGranted = true
                if (override === 'REVOKE') isEffectivelyGranted = false

                return (
                  <div key={perm.id} className="flex items-center justify-between rounded-xl border border-line bg-canvas/50 p-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="font-bold text-ink">{perm.name}</div>
                        {override === 'GRANT' && <span className="text-[10px] bg-emerald-500/20 text-emerald-700 px-2 py-0.5 rounded-full font-bold">ممنوحة استثنائياً</span>}
                        {override === 'REVOKE' && <span className="text-[10px] bg-red-500/20 text-red-700 px-2 py-0.5 rounded-full font-bold">مسحوبة استثنائياً</span>}
                      </div>
                      {perm.description && (
                        <div className="text-xs text-muted mt-1">{perm.description}</div>
                      )}
                      <div className="text-[11px] text-zinc-500 mt-2 flex items-center gap-1">
                        الوضع الافتراضي للدور: 
                        {isBaseGranted ? (
                          <span className="text-emerald-600 flex items-center gap-1"><Check size={12}/> يمتلك الصلاحية</span>
                        ) : (
                          <span className="text-zinc-500 flex items-center gap-1"><X size={12}/> لا يمتلك الصلاحية</span>
                        )}
                      </div>
                    </div>

                    <div className="flex bg-canvas rounded-lg p-1 border border-line">
                      <button
                        onClick={() => handleToggle(perm.id, 'INHERIT')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition flex items-center gap-1.5 ${
                          override === 'INHERIT' ? 'bg-zinc-200 text-ink shadow-sm' : 'text-muted hover:text-ink'
                        }`}
                      >
                        <AlertCircle size={14} />
                        افتراضي
                      </button>
                      <button
                        onClick={() => handleToggle(perm.id, 'GRANT')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition flex items-center gap-1.5 ${
                          override === 'GRANT' ? 'bg-emerald-500/20 text-emerald-700 border border-emerald-500/30' : 'text-muted hover:text-emerald-700/70'
                        }`}
                      >
                        <CheckCircle2 size={14} />
                        منح
                      </button>
                      <button
                        onClick={() => handleToggle(perm.id, 'REVOKE')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition flex items-center gap-1.5 ${
                          override === 'REVOKE' ? 'bg-red-500/20 text-red-700 border border-red-500/30' : 'text-muted hover:text-red-700/70'
                        }`}
                      >
                        <XCircle size={14} />
                        سحب
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="border-t border-line p-6 bg-canvas/50 rounded-b-2xl">
          <button 
            onClick={onClose}
            className="w-full rounded-xl bg-primary-solid py-3 text-sm font-bold text-white shadow-lg transition hover:bg-primary-solid-hover focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  )
}
