'use client'

import { useState, useTransition } from 'react'
import { Building2, MapPin, Network, Users, Plus, Trash2, ShieldAlert, Pencil, Check, X as XIcon } from 'lucide-react'

import {
  createCompany,
  createCountry,
  createBranch,
  createTeam,
  deleteCountry,
  deleteBranch,
  deleteTeam,
  updateCountry,
  updateBranch,
  updateTeam,
} from '@/app/actions/hierarchy'


type Company = { id: string; name: string }
type Country = { id: string; company_id: string; name: string; code: string }
type Branch = { id: string; country_id: string; name: string }
type Team = { id: string; branch_id: string; name: string }

interface Props {
  initialCompanies: Company[]
  initialCountries: Country[]
  initialBranches: Branch[]
  initialTeams: Team[]
}

export default function HierarchyClient({
  initialCompanies,
  initialCountries,
  initialBranches,
  initialTeams,
}: Props) {
  const [isPending, startTransition] = useTransition()
  
  // Create state for quick UI feedback
  const [companies, setCompanies] = useState(initialCompanies)
  const [countries, setCountries] = useState(initialCountries)
  const [branches, setBranches] = useState(initialBranches)
  const [teams, setTeams] = useState(initialTeams)

  // Forms states
  const [newCompanyName, setNewCompanyName] = useState('')
  const [newCountryName, setNewCountryName] = useState('')
  const [newCountryCode, setNewCountryCode] = useState('')
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null)
  
  const [newBranchName, setNewBranchName] = useState('')
  const [activeCountryId, setActiveCountryId] = useState<string | null>(null)

  const [newTeamName, setNewTeamName] = useState('')
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null)

  // Edit mode state
  const [editingCountryId, setEditingCountryId] = useState<string | null>(null)
  const [editCountryName, setEditCountryName] = useState('')
  const [editCountryCode, setEditCountryCode] = useState('')

  const [editingBranchId, setEditingBranchId] = useState<string | null>(null)
  const [editBranchName, setEditBranchName] = useState('')

  const [editingTeamId, setEditingTeamId] = useState<string | null>(null)
  const [editTeamName, setEditTeamName] = useState('')


  const handleCreateCompany = () => {
    if (!newCompanyName.trim()) return
    startTransition(async () => {
      const res = await createCompany(newCompanyName)
      if (res.success && res.data) {
        setCompanies([...companies, res.data])
        setNewCompanyName('')
      } else {
        alert(res.error)
      }
    })
  }

  const handleCreateCountry = (company_id: string) => {
    if (!newCountryName.trim() || !newCountryCode.trim()) return
    startTransition(async () => {
      const res = await createCountry(company_id, newCountryName, newCountryCode)
      if (res.success && res.data) {
        setCountries([...countries, res.data])
        setNewCountryName('')
        setNewCountryCode('')
        setActiveCompanyId(null)
      } else {
        alert(res.error)
      }
    })
  }

  const handleDeleteCountry = (id: string) => {
    if (!confirm('هل أنت متأكد من حذف هذه الدولة؟')) return
    startTransition(async () => {
      const res = await deleteCountry(id)
      if (res.success) {
        setCountries(countries.filter(c => c.id !== id))
      } else {
        alert(res.error)
      }
    })
  }

  const handleCreateBranch = (country_id: string) => {
    if (!newBranchName.trim()) return
    startTransition(async () => {
      const res = await createBranch(country_id, newBranchName)
      if (res.success && res.data) {
        setBranches([...branches, res.data])
        setNewBranchName('')
        setActiveCountryId(null)
      } else {
        alert(res.error)
      }
    })
  }

  const handleDeleteBranch = (id: string) => {
    if (!confirm('هل أنت متأكد من حذف هذا الفرع؟')) return
    startTransition(async () => {
      const res = await deleteBranch(id)
      if (res.success) {
        setBranches(branches.filter(b => b.id !== id))
      } else {
        alert(res.error)
      }
    })
  }

  const handleCreateTeam = (branch_id: string) => {
    if (!newTeamName.trim()) return
    startTransition(async () => {
      const res = await createTeam(branch_id, newTeamName)
      if (res.success && res.data) {
        setTeams([...teams, res.data])
        setNewTeamName('')
        setActiveBranchId(null)
      } else {
        alert(res.error)
      }
    })
  }

  const handleDeleteTeam = (id: string) => {
    if (!confirm('هل أنت متأكد من حذف هذا الفريق؟')) return
    startTransition(async () => {
      const res = await deleteTeam(id)
      if (res.success) {
        setTeams(teams.filter(t => t.id !== id))
      } else {
        alert(res.error)
      }
    })
  }

  const handleUpdateCountry = (id: string) => {
    if (!editCountryName.trim() || !editCountryCode.trim()) return
    startTransition(async () => {
      const res = await updateCountry(id, editCountryName, editCountryCode)
      if (res.success && res.data) {
        setCountries(countries.map(c => c.id === id ? res.data : c))
        setEditingCountryId(null)
      } else {
        alert(res.error)
      }
    })
  }

  const handleUpdateBranch = (id: string) => {
    if (!editBranchName.trim()) return
    startTransition(async () => {
      const res = await updateBranch(id, editBranchName)
      if (res.success && res.data) {
        setBranches(branches.map(b => b.id === id ? res.data : b))
        setEditingBranchId(null)
      } else {
        alert(res.error)
      }
    })
  }

  const handleUpdateTeam = (id: string) => {
    if (!editTeamName.trim()) return
    startTransition(async () => {
      const res = await updateTeam(id, editTeamName)
      if (res.success && res.data) {
        setTeams(teams.map(t => t.id === id ? res.data : t))
        setEditingTeamId(null)
      } else {
        alert(res.error)
      }
    })
  }


  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-5xl">
        
        {/* Header */}
        <header className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/15 ring-1 ring-blue-500/30">
              <Network size={24} className="text-blue-600" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">الهيكل التنظيمي (Hierarchy)</h1>
              <p className="text-sm text-muted">إدارة الشركات، الدول، الفروع، والفرق</p>
            </div>
          </div>
        </header>

        {/* Global Loading Overlay */}
        {isPending && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/50 backdrop-blur-sm">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
          </div>
        )}

        {/* Empty State / Create First Company */}
        {companies.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-surface p-8 text-center">
            <Building2 size={48} className="mx-auto mb-4 text-zinc-500" />
            <h2 className="mb-2 text-lg font-bold text-ink">لا توجد شركات حتى الآن</h2>
            <p className="mb-6 text-sm text-muted">ابدأ بإنشاء الشركة الأم لتتمكن من إضافة الدول والفروع.</p>
            <div className="mx-auto flex max-w-sm gap-2">
              <input
                type="text"
                placeholder="اسم الشركة"
                value={newCompanyName}
                onChange={e => setNewCompanyName(e.target.value)}
                className="flex-1 rounded-lg border border-line bg-canvas px-4 py-2 text-sm text-ink placeholder-zinc-400 outline-none transition focus:border-blue-500"
              />
              <button
                onClick={handleCreateCompany}
                disabled={isPending || !newCompanyName.trim()}
                className="rounded-lg bg-primary-solid px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-50"
              >
                إنشاء
              </button>
            </div>
          </div>
        )}

        {/* Hierarchy Tree */}
        <div className="space-y-6">
          {companies.map(company => (
            <div key={company.id} className="rounded-2xl border border-line bg-surface p-6 shadow-xl">
              
              {/* Company Level */}
              <div className="flex items-center justify-between mb-6 border-b border-line pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-700">
                    <Building2 size={20} />
                  </div>
                  <h2 className="text-xl font-bold text-ink">{company.name}</h2>
                </div>
                <button
                  onClick={() => setActiveCompanyId(activeCompanyId === company.id ? null : company.id)}
                  className="flex items-center gap-2 rounded-lg bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-zinc-100"
                >
                  <Plus size={14} /> إضافة دولة
                </button>
              </div>

              {/* Add Country Form */}
              {activeCompanyId === company.id && (
                <div className="mb-6 flex gap-2 rounded-xl bg-canvas p-4 ring-1 ring-line">
                  <input
                    type="text"
                    placeholder="اسم الدولة (مثال: السعودية)"
                    value={newCountryName}
                    onChange={e => setNewCountryName(e.target.value)}
                    className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-indigo-500"
                  />
                  <input
                    type="text"
                    placeholder="الكود (مثال: SA)"
                    value={newCountryCode}
                    onChange={e => setNewCountryCode(e.target.value)}
                    className="w-32 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-indigo-500"
                  />
                  <button
                    onClick={() => handleCreateCountry(company.id)}
                    className="rounded-lg bg-primary-solid px-4 py-2 text-sm font-bold text-white hover:bg-primary-solid-hover"
                  >
                    حفظ
                  </button>
                </div>
              )}

              {/* Countries List */}
              <div className="space-y-4 ps-6">
                {countries.filter(c => c.company_id === company.id).map(country => (
                  <div key={country.id} className="relative rounded-xl border border-line bg-canvas/50 p-4">
                    {/* Tree line connector */}
                    <div className="absolute -start-6 top-8 h-px w-6 bg-zinc-100"></div>
                    
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700">
                          <MapPin size={16} />
                        </div>
                        {editingCountryId === country.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editCountryName}
                              onChange={e => setEditCountryName(e.target.value)}
                              className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-emerald-500 w-36"
                            />
                            <input
                              type="text"
                              value={editCountryCode}
                              onChange={e => setEditCountryCode(e.target.value)}
                              className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink outline-none focus:border-emerald-500 w-16"
                            />
                            <button onClick={() => handleUpdateCountry(country.id)} className="text-emerald-700 hover:text-emerald-700 p-1"><Check size={14} /></button>
                            <button onClick={() => setEditingCountryId(null)} className="text-muted hover:text-ink p-1"><XIcon size={14} /></button>
                          </div>
                        ) : (
                          <h3 className="font-bold text-ink">{country.name} <span className="text-xs text-zinc-500">({country.code})</span></h3>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {editingCountryId !== country.id && (
                          <button
                            onClick={() => { setEditingCountryId(country.id); setEditCountryName(country.name); setEditCountryCode(country.code) }}
                            className="text-muted hover:text-ink px-2"
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => setActiveCountryId(activeCountryId === country.id ? null : country.id)}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-primary-hover/10"
                        >
                          <Plus size={14} /> فرع
                        </button>
                        <button onClick={() => handleDeleteCountry(country.id)} className="text-red-700 hover:text-red-700 px-2">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>


                    {/* Add Branch Form */}
                    {activeCountryId === country.id && (
                      <div className="mb-4 flex gap-2 rounded-lg bg-surface p-3 ring-1 ring-line ms-4">
                        <input
                          type="text"
                          placeholder="اسم الفرع (مثال: فرع الرياض)"
                          value={newBranchName}
                          onChange={e => setNewBranchName(e.target.value)}
                          className="flex-1 rounded-md border border-line bg-canvas px-3 py-1.5 text-sm text-ink outline-none focus:border-emerald-500"
                        />
                        <button
                          onClick={() => handleCreateBranch(country.id)}
                          className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-emerald-500"
                        >
                          حفظ
                        </button>
                      </div>
                    )}

                    {/* Branches List */}
                    <div className="space-y-3 ps-8 border-s border-line ms-4">
                      {branches.filter(b => b.country_id === country.id).map(branch => (
                        <div key={branch.id} className="relative rounded-lg bg-zinc-50 p-3 border border-line">
                           <div className="absolute -start-8 top-5 h-px w-8 bg-zinc-100"></div>
                           
                           <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Network size={14} className="text-amber-600" />
                                {editingBranchId === branch.id ? (
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={editBranchName}
                                      onChange={e => setEditBranchName(e.target.value)}
                                      className="rounded border border-line bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-amber-500 w-32"
                                    />
                                    <button onClick={() => handleUpdateBranch(branch.id)} className="text-emerald-700 hover:text-emerald-700"><Check size={12} /></button>
                                    <button onClick={() => setEditingBranchId(null)} className="text-muted hover:text-ink"><XIcon size={12} /></button>
                                  </div>
                                ) : (
                                  <span className="text-sm font-semibold text-zinc-700">{branch.name}</span>
                                )}
                              </div>
                              <div className="flex gap-2">
                                {editingBranchId !== branch.id && (
                                  <button onClick={() => { setEditingBranchId(branch.id); setEditBranchName(branch.name) }} className="text-muted hover:text-ink">
                                    <Pencil size={12} />
                                  </button>
                                )}
                                <button
                                  onClick={() => setActiveBranchId(activeBranchId === branch.id ? null : branch.id)}
                                  className="text-xs text-amber-700 hover:text-amber-700"
                                >
                                  <Plus size={14} /> فريق
                                </button>
                                <button onClick={() => handleDeleteBranch(branch.id)} className="text-red-700/70 hover:text-red-700 ms-2">
                                  <Trash2 size={14} />
                                </button>
                              </div>
                           </div>

                           {/* Add Team Form */}
                           {activeBranchId === branch.id && (
                            <div className="mt-3 flex gap-2 rounded bg-canvas p-2 ring-1 ring-line">
                              <input
                                type="text"
                                placeholder="اسم الفريق"
                                value={newTeamName}
                                onChange={e => setNewTeamName(e.target.value)}
                                className="flex-1 rounded border border-line bg-surface px-2 py-1 text-xs text-ink outline-none focus:border-amber-500"
                              />
                              <button
                                onClick={() => handleCreateTeam(branch.id)}
                                className="rounded bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-500"
                              >
                                حفظ
                              </button>
                            </div>
                           )}

                           {/* Teams List */}
                           <div className="mt-2 space-y-1 ps-6 border-s border-line ms-2">
                             {teams.filter(t => t.branch_id === branch.id).map(team => (
                               <div key={team.id} className="relative flex items-center justify-between group">
                                  <div className="absolute -start-6 top-2 h-px w-4 bg-zinc-50"></div>
                                  <div className="flex items-center gap-2">
                                    <Users size={12} className="text-muted" />
                                    {editingTeamId === team.id ? (
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={editTeamName}
                                          onChange={e => setEditTeamName(e.target.value)}
                                          className="rounded border border-line bg-surface px-2 py-0.5 text-xs text-ink outline-none focus:border-indigo-500 w-28"
                                        />
                                        <button onClick={() => handleUpdateTeam(team.id)} className="text-emerald-700 hover:text-emerald-700"><Check size={11} /></button>
                                        <button onClick={() => setEditingTeamId(null)} className="text-muted hover:text-ink"><XIcon size={11} /></button>
                                      </div>
                                    ) : (
                                      <span className="text-xs text-muted">{team.name}</span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {editingTeamId !== team.id && (
                                      <button onClick={() => { setEditingTeamId(team.id); setEditTeamName(team.name) }} className="text-zinc-500 hover:text-ink opacity-0 group-hover:opacity-100 transition">
                                        <Pencil size={11} />
                                      </button>
                                    )}
                                    <button onClick={() => handleDeleteTeam(team.id)} className="text-red-700/50 hover:text-red-700 opacity-0 group-hover:opacity-100 transition">
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                               </div>
                             ))}
                           </div>

                        </div>
                      ))}
                    </div>

                  </div>
                ))}
              </div>

            </div>
          ))}
        </div>

      </div>
    </div>
  )
}
