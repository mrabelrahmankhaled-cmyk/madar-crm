'use client'

import { X, Search } from 'lucide-react'
import type { SystemField } from '@/types/database'
import { useState, useMemo } from 'react'

export interface FilterState {
  [key: string]: any
}

export interface Profile {
  id: string
  full_name: string
  role?: string
  team_id?: string | null
  teams?: { id: string; name: string } | { id: string; name: string }[] | null
  roles?: { name: string } | { name: string }[] | null
}

export interface TeamOption {
  id: string
  name: string
}

interface LeadFiltersPanelProps {
  isOpen: boolean
  onClose: () => void
  systemFields: SystemField[]
  profiles: Profile[]
  teams?: TeamOption[]
  filters: FilterState
  onFilterChange: (filters: FilterState) => void
  onClearAll: () => void
  currentUser?: { id: string; full_name: string; role: string; data_scope_level?: string }
}

export default function LeadFiltersPanel({
  isOpen,
  onClose,
  systemFields,
  profiles,
  teams = [],
  filters,
  onFilterChange,
  onClearAll,
  currentUser
}: LeadFiltersPanelProps) {
  const [search, setSearch] = useState('')

  // Use systemFields directly, but ensure created_at is always available as a system metadata field
  // if not already present.
  const allFields = useMemo(() => {
    const fields = [...systemFields]

    // Determine if team filter should be displayed (managers / admins who see multiple teams)
    const showTeamFilter = teams && teams.length > 0 && currentUser?.data_scope_level !== 'OWN' && currentUser?.data_scope_level !== 'TEAM'

    // Always inject base columns that aren't in system_fields
    const baseFields = [
      ...(showTeamFilter ? [{
        id: 'meta-team',
        module: 'LEADS',
        field_name: 'team_id',
        field_label: 'فريق العمل',
        field_type: 'LOOKUP_TEAM',
        is_active: true,
        is_required: false,
        options: null,
        display_order: -1,
        section_name: 'المعلومات الأساسية',
      }] : []),
      {
        id: 'meta-owner',
        module: 'LEADS',
        field_name: 'owner_id',
        field_label: 'الموظف المسؤول',
        field_type: 'LOOKUP',
        is_active: true,
        is_required: false,
        options: null,
        display_order: 0,
        section_name: 'المعلومات الأساسية',
      },
      {
        id: 'meta-status',
        module: 'LEADS',
        field_name: 'lead_status',
        field_label: 'حالة العميل',
        field_type: 'SINGLE_LINE',
        is_active: true,
        is_required: false,
        options: null,
        display_order: 1,
        section_name: 'المعلومات الأساسية',
      },
      {
        id: 'meta-source',
        module: 'LEADS',
        field_name: 'lead_source',
        field_label: 'مصدر العميل',
        field_type: 'SINGLE_LINE',
        is_active: true,
        is_required: false,
        options: null,
        display_order: 2,
        section_name: 'المعلومات الأساسية',
      },
      {
        id: 'meta-created',
        module: 'LEADS',
        field_name: 'created_at',
        field_label: 'تاريخ الإنشاء',
        field_type: 'DATE',
        is_active: true,
        is_required: false,
        options: null,
        display_order: 3,
        section_name: 'بيانات النظام',
      },
      {
        id: 'meta-updated',
        module: 'LEADS',
        field_name: 'updated_at',
        field_label: 'تاريخ النقل (أو آخر تحديث)',
        field_type: 'DATE',
        is_active: true,
        is_required: false,
        options: null,
        display_order: 4,
        section_name: 'بيانات النظام',
      },
    ] as any[]

    // Inject only if not already present (maintain order: owner first, then others)
    const toInject = baseFields.filter(bf => !fields.some(f => f.field_name === bf.field_name))
    return [...toInject, ...fields]
  }, [systemFields])

  // Group by section and filter by search
  const groupedFields = useMemo(() => {
    const q = search.toLowerCase()
    const map = new Map<string, any[]>()
    
    allFields.forEach(field => {
      if (q && !field.field_label?.toLowerCase().includes(q)) return
      
      const section = field.section_name || 'حقول مخصصة'
      if (!map.has(section)) map.set(section, [])
      map.get(section)!.push(field)
    })
    
    return Array.from(map.entries())
  }, [allFields, search])

  const handleFieldChange = (fieldName: string, value: any) => {
    const newFilters = { ...filters }
    if (value === '' || value === undefined || value === null) {
      delete newFilters[fieldName]
    } else {
      newFilters[fieldName] = value
    }
    onFilterChange(newFilters)
  }

  const getOptions = (field: any): string[] => {
    if (field.options && Array.isArray(field.options)) {
      return field.options.filter((o: any) => typeof o === 'string')
    }
    return []
  }

  const isLeader = (p: Profile) => {
    const dynamicRole = Array.isArray(p.roles) ? p.roles[0]?.name : p.roles?.name
    return (
      dynamicRole === 'قائد فريق' ||
      p.role === 'SALES_SUPERVISOR' ||
      p.full_name?.toLowerCase().includes('تيم ليدر') ||
      p.full_name?.includes('قائد')
    )
  }

  const formatMemberLabel = (p: Profile) => {
    const leader = isLeader(p)
    if (!leader) return p.full_name || 'بدون اسم'
    if (p.full_name?.includes('تيم ليدر') || p.full_name?.includes('قائد')) {
      return `⭐ ${p.full_name}`
    }
    return `⭐ ${p.full_name} (قائد الفريق)`
  }

  const sortMembersWithLeaderFirst = (members: Profile[]) => {
    return [...members].sort((a, b) => {
      const aLeader = isLeader(a)
      const bLeader = isLeader(b)
      if (aLeader && !bLeader) return -1
      if (!aLeader && bLeader) return 1
      return (a.full_name || '').localeCompare(b.full_name || '', 'ar')
    })
  }

  const renderOwnerOptions = () => {
    // If a specific team is selected in filters, only show profiles in that team
    if (filters['team_id']) {
      const teamProfiles = profiles.filter(p => p.team_id === filters['team_id'])
      const sorted = sortMembersWithLeaderFirst(teamProfiles)
      return sorted.map(p => (
        <option key={p.id} value={p.id}>
          {formatMemberLabel(p)}
        </option>
      ))
    }

    // For a Team Leader (TEAM scope), profiles is already scoped to her team members.
    // Display all members directly with leader first!
    if (currentUser?.data_scope_level === 'TEAM') {
      const sorted = sortMembersWithLeaderFirst(profiles)
      return sorted.map(p => (
        <option key={p.id} value={p.id}>
          {formatMemberLabel(p)}
        </option>
      ))
    }

    // For admins/managers who have access to multiple teams, group by team using optgroup
    const teamsMap = new Map<string, { name: string; members: Profile[] }>()
    const unassigned: Profile[] = []

    profiles.forEach(p => {
      const teamObj = Array.isArray(p.teams) ? p.teams[0] : p.teams
      const teamId = p.team_id || teamObj?.id
      const teamName = teamObj?.name || teams?.find(t => t.id === teamId)?.name

      if (teamId && teamName) {
        if (!teamsMap.has(teamId)) {
          teamsMap.set(teamId, { name: teamName, members: [] })
        }
        teamsMap.get(teamId)!.members.push(p)
      } else {
        unassigned.push(p)
      }
    })

    if (teamsMap.size > 1) {
      // Sort teams: Sales teams first, Administrative teams ('مسؤول' / 'إداريون') at the bottom
      const sortedTeams = Array.from(teamsMap.entries()).sort(([, a], [, b]) => {
        const isMgmtA = a.name.includes('مسؤول') || a.name.includes('إدار')
        const isMgmtB = b.name.includes('مسؤول') || b.name.includes('إدار')
        if (isMgmtA && !isMgmtB) return 1
        if (!isMgmtA && isMgmtB) return -1
        return a.name.localeCompare(b.name, 'ar')
      })

      return (
        <>
          {sortedTeams.map(([tid, t]) => {
            const sortedMembers = sortMembersWithLeaderFirst(t.members)
            return (
              <optgroup key={tid} label={t.name}>
                {sortedMembers.map(p => (
                  <option key={p.id} value={p.id}>
                    {formatMemberLabel(p)}
                  </option>
                ))}
              </optgroup>
            )
          })}
          {unassigned.length > 0 && (
            <optgroup label="بدون فريق / إداريون">
              {sortMembersWithLeaderFirst(unassigned).map(p => (
                <option key={p.id} value={p.id}>
                  {formatMemberLabel(p)}
                </option>
              ))}
            </optgroup>
          )}
        </>
      )
    }

    return sortMembersWithLeaderFirst(profiles).map(p => (
      <option key={p.id} value={p.id}>
        {formatMemberLabel(p)}
      </option>
    ))
  }

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div 
          className="fixed inset-0 z-[9998] bg-canvas/60 backdrop-blur-sm transition-opacity"
          onClick={onClose}
        />
      )}

      {/* Slide-over Panel */}
      <div 
        className={`fixed inset-y-0 left-0 z-[9999] w-full max-w-sm transform bg-canvas border-r border-line shadow-2xl transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <h2 className="text-lg font-bold text-ink">عوامل التصفية</h2>
            <div className="flex items-center gap-2">
              <button
                onClick={onClearAll}
                className="p-2 text-muted hover:text-primary-ink transition-colors"
                title="مسح الفلاتر"
                type="button"
              >
                مسح
              </button>
              <button
                onClick={onClose}
                className="p-2 text-muted hover:text-ink transition-colors"
                type="button"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Search Fields */}
          <div className="border-b border-line p-4">
            <div className="relative">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" size={16} />
              <input 
                type="text"
                placeholder="البحث في الحقول..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface py-2 pr-10 pl-4 text-sm text-ink placeholder-zinc-400 focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Fields List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar">
            {groupedFields.length === 0 ? (
              <p className="text-center text-sm text-zinc-500">لا توجد حقول مطابقة.</p>
            ) : (
              groupedFields.map(([section, fields]) => (
                <div key={section} className="space-y-3">
                  <h3 className="text-xs font-semibold text-primary-ink uppercase tracking-wider">{section}</h3>
                  <div className="space-y-4">
                    {fields.map(field => {
                      const val = filters[field.field_name] || ''
                      
                      return (
                        <div key={field.field_name}>
                          <label className="mb-1.5 block text-xs font-medium text-zinc-700">
                            {field.field_label}
                          </label>
                          
                          {/* Render Input based on type */}
                          {field.field_type === 'PICKLIST' || field.field_type === 'RADIO_BUTTON' ? (
                            <select
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            >
                              <option value="">— أي قيمة —</option>
                              {getOptions(field).map((o: string) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          ) : field.field_type === 'LOOKUP_TEAM' && field.field_name === 'team_id' ? (
                            <select
                              value={val}
                              onChange={e => {
                                handleFieldChange(field.field_name, e.target.value)
                                if (filters['owner_id']) {
                                  const owner = profiles.find(p => p.id === filters['owner_id'])
                                  if (e.target.value && owner && owner.team_id !== e.target.value) {
                                    handleFieldChange('owner_id', '')
                                  }
                                }
                              }}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            >
                              <option value="">— كل الفرق (عرض شامل) —</option>
                              {teams?.map(t => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                              ))}
                            </select>
                          ) : field.field_type === 'LOOKUP' && field.field_name === 'owner_id' ? (
                            <select
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            >
                              <option value="">
                                {currentUser?.data_scope_level === 'TEAM'
                                  ? '— جميع أعضاء الفريق (عرض جماعي) —'
                                  : filters['team_id']
                                  ? '— جميع أعضاء هذا الفريق (عرض جماعي) —'
                                  : '— أي موظف (عرض جماعي شامل) —'}
                              </option>
                              {renderOwnerOptions()}
                            </select>
                          ) : field.field_type === 'DATE' ? (
                            <input
                              type="date"
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            />
                          ) : field.field_type === 'DATETIME' ? (
                            <input
                              type="datetime-local"
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            />
                          ) : field.field_type === 'CHECKBOX' ? (
                            <select
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            >
                              <option value="">— أي حالة —</option>
                              <option value="true">نعم</option>
                              <option value="false">لا</option>
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={val}
                              onChange={e => handleFieldChange(field.field_name, e.target.value)}
                              placeholder={`بحث بـ ${field.field_label}...`}
                              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
          
          {/* Footer */}
          <div className="border-t border-line p-4 bg-canvas">
             <button
                onClick={onClose}
                type="button"
                className="w-full rounded-xl bg-primary-solid py-3 text-sm font-bold text-white transition hover:bg-primary-solid-hover"
              >
                تطبيق عوامل التصفية
              </button>
          </div>
        </div>
      </div>
    </>
  )
}
