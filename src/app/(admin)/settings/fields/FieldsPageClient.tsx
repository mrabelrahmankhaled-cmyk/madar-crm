'use client'

import { useState, useTransition, useOptimistic } from 'react'
import Link from 'next/link'
import {
  Settings2,
  Plus,
  Search,
  ToggleLeft,
  ToggleRight,
  ChevronRight,
  Layers,
  CheckCircle2,
  XCircle,
  Pen,
  Trash2,
} from 'lucide-react'
import FieldBuilderModal from '@/components/settings/FieldBuilderModal'
import { toggleFieldActive, deleteField } from '@/app/actions/fields'
import type { SystemField, CustomFieldType, CrmModule } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Badge styles per field type group
// ─────────────────────────────────────────────────────────────────────────────

const FIELD_TYPE_COLOR: Record<string, string> = {
  SINGLE_LINE:  'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  MULTI_LINE:   'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  EMAIL:        'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  PHONE:        'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  URL:          'bg-sky-500/15 text-sky-700 ring-sky-500/25',
  PICKLIST:     'bg-amber-500/15 text-amber-700 ring-amber-500/25',
  MULTI_SELECT: 'bg-amber-500/15 text-amber-700 ring-amber-500/25',
  RADIO_BUTTON: 'bg-amber-500/15 text-amber-700 ring-amber-500/25',
  CHECKBOX:     'bg-amber-500/15 text-amber-700 ring-amber-500/25',
  DATE:         'bg-purple-500/15 text-purple-700 ring-purple-500/25',
  DATETIME:     'bg-purple-500/15 text-purple-700 ring-purple-500/25',
  NUMBER:       'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  LONG_INT:     'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  DECIMAL:      'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  CURRENCY:     'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  PERCENTAGE:   'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  AUTO_NUMBER:  'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25',
  LOOKUP:       'bg-red-500/15 text-red-700 ring-red-500/25',
  FILE_UPLOAD:  'bg-red-500/15 text-red-700 ring-red-500/25',
  IMAGE_UPLOAD: 'bg-red-500/15 text-red-700 ring-red-500/25',
}

const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  SINGLE_LINE:   'نص سطر واحد',
  MULTI_LINE:    'نص متعدد الأسطر',
  EMAIL:         'البريد الإلكتروني',
  PHONE:         'رقم الهاتف',
  PICKLIST:      'قائمة منسدلة',
  MULTI_SELECT:  'اختيار متعدد',
  DATE:          'تاريخ',
  DATETIME:      'تاريخ ووقت',
  NUMBER:        'رقم صحيح',
  AUTO_NUMBER:   'ترقيم تلقائي',
  CURRENCY:      'عملة',
  DECIMAL:       'رقم عشري',
  PERCENTAGE:    'نسبة مئوية',
  LONG_INT:      'رقم صحيح كبير',
  CHECKBOX:      'مربع اختيار (نعم/لا)',
  URL:           'رابط ويب',
  LOOKUP:        'حقل بحث (علاقة)',
  FILE_UPLOAD:   'رفع ملف',
  IMAGE_UPLOAD:  'رفع صورة',
  RADIO_BUTTON:  'أزرار اختيار',
}

const MODULE_COLOR: Record<CrmModule, string> = {
  LEADS:    'bg-violet-500/15 text-violet-700',
  CONTACTS: 'bg-violet-500/15 text-violet-700', // Kept for TS satisfaction if CrmModule still has them
  DEALS:    'bg-violet-500/15 text-violet-700',
  ACCOUNTS: 'bg-violet-500/15 text-violet-700',
}

const MODULE_LABELS: Record<string, string> = {
  ALL: 'الكل',
  LEADS: 'العملاء المحتملون',
}

// ─────────────────────────────────────────────────────────────────────────────
//  Props
// ─────────────────────────────────────────────────────────────────────────────

interface FieldsPageClientProps {
  initialFields: SystemField[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  Component
// ─────────────────────────────────────────────────────────────────────────────

export default function FieldsPageClient({ initialFields }: FieldsPageClientProps) {
  const [isModalOpen, setIsModalOpen]   = useState(false)
  const [editingField, setEditingField] = useState<SystemField | null>(null)
  const [search, setSearch]             = useState('')
  const [moduleFilter, setModuleFilter] = useState<CrmModule | 'ALL'>('ALL')
  const [, startTransition]             = useTransition()

  const existingSections = Array.from(new Set(initialFields.map((f) => f.section_name || 'General')))

  const isProtectedField = (fieldName: string) => {
    return [
      'lead_name',
      'unified_phone',
      'owner_id',
      'last_contact_date',
      'first_name',
      'last_name',
      'email',
      'phone',
      'company'
    ].includes(fieldName)
  }

  // Optimistic list for instant UI feedback when toggling active state
  const [optimisticFields, applyOptimistic] = useOptimistic(
    initialFields,
    (state: SystemField[], update: { id: string; is_active: boolean; action?: 'delete' }) => {
      if (update.action === 'delete') {
        return state.filter((f) => f.id !== update.id)
      }
      return state.map((f) =>
        f.id === update.id ? { ...f, is_active: update.is_active } : f,
      )
    }
  )

  // ── Filtering ─────────────────────────────────────────────────────────────
  const filtered = optimisticFields.filter((f) => {
    const matchesModule = moduleFilter === 'ALL' || f.module === moduleFilter
    const q = search.toLowerCase()
    const matchesSearch =
      !q ||
      f.field_label.toLowerCase().includes(q) ||
      f.field_name.toLowerCase().includes(q) ||
      f.section_name.toLowerCase().includes(q)
    return matchesModule && matchesSearch
  })

  // ── Stats cards data ───────────────────────────────────────────────────────
  const totalActive   = optimisticFields.filter((f) => f.is_active).length
  const totalRequired = optimisticFields.filter((f) => f.is_required).length
  const uniqueModules = new Set(optimisticFields.map((f) => f.module)).size

  // ── Handlers ──────────────────────────────────────────────────────────────
  function handleToggleActive(field: SystemField) {
    if (isProtectedField(field.field_name)) return

    startTransition(async () => {
      const next = !field.is_active
      applyOptimistic({ id: field.id, is_active: next })
      await toggleFieldActive(field.id, next)
    })
  }

  function handleDelete(field: SystemField) {
    if (isProtectedField(field.field_name)) return
    if (!confirm('هل أنت متأكد من حذف هذا الحقل نهائياً؟')) return

    startTransition(async () => {
      applyOptimistic({ id: field.id, is_active: field.is_active, action: 'delete' })
      await deleteField(field.id)
    })
  }

  function handleSuccess() {
    setIsModalOpen(false)
    setEditingField(null)
  }

  function handleEdit(field: SystemField) {
    setEditingField(field)
    setIsModalOpen(true)
  }

  function handleCreateNew() {
    setEditingField(null)
    setIsModalOpen(true)
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-surface">

      {/* ── Top gradient accent ─────────────────────────────────────────── */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover"
      />

      <div className="mx-auto max-w-6xl px-6 py-10">

        {/* ── Page header ───────────────────────────────────────────────── */}
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600/20 ring-1 ring-violet-500/30">
              <Settings2 size={20} className="text-violet-700" />
            </div>
            <div>
              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-500 mb-1" dir="rtl">
                <Link prefetch={false} href="/settings" className="hover:text-ink transition">الإعدادات</Link>
                <ChevronRight size={12} className="rotate-180" />
                <span className="text-zinc-700">منشئ الحقول</span>
              </nav>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                منشئ الحقول المخصصة
              </h1>
            </div>
          </div>

          <button
            id="open-create-field-modal"
            onClick={handleCreateNew}
            className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-primary/20 transition hover:bg-primary-solid-hover active:scale-95"
          >
            <Plus size={16} />
            إضافة حقل جديد
          </button>
        </header>

        {/* ── Stat cards ────────────────────────────────────────────────── */}
        <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            {
              label: 'إجمالي الحقول',
              value: optimisticFields.length,
              icon: <Layers size={16} className="text-violet-700" />,
              color: 'from-violet-600/10',
            },
            {
              label: 'نشط',
              value: totalActive,
              icon: <CheckCircle2 size={16} className="text-emerald-700" />,
              color: 'from-emerald-600/10',
            },
            {
              label: 'مطلوب',
              value: totalRequired,
              icon: <XCircle size={16} className="text-red-700" />,
              color: 'from-red-600/10',
            },
            {
              label: 'الوحدات',
              value: uniqueModules,
              icon: <Settings2 size={16} className="text-sky-700" />,
              color: 'from-sky-600/10',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className={`rounded-2xl border border-line bg-gradient-to-br ${stat.color} to-transparent p-4`}
            >
              <div className="mb-2 flex items-center gap-2">
                {stat.icon}
                <span className="text-xs text-muted">{stat.label}</span>
              </div>
              <p className="text-2xl font-bold text-ink">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* ── Filters bar ───────────────────────────────────────────────── */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Search */}
          <div className="relative flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500"
              aria-hidden="true"
            />
            <input
              id="field-search"
              type="search"
              placeholder="البحث بالاسم أو المفتاح أو القسم..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search fields"
              className="w-full rounded-xl border border-line bg-zinc-50 py-2.5 ps-9 pe-4 text-sm text-ink placeholder:text-zinc-500 outline-none transition focus:border-violet-500 focus:ring-1 focus:ring-violet-500/40"
            />
          </div>

          {/* Module filter pills */}
          <div className="flex gap-2" role="group" aria-label="Filter by module">
            {(['ALL', 'LEADS'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setModuleFilter(m)}
                aria-pressed={moduleFilter === m}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  moduleFilter === m
                    ? 'bg-primary-solid text-white'
                    : 'border border-line bg-zinc-50 text-muted hover:border-line hover:text-ink'
                }`}
              >
                {MODULE_LABELS[m] || m}
              </button>
            ))}
          </div>
        </div>

        {/* ── Fields table ──────────────────────────────────────────────── */}
        <div className="overflow-hidden rounded-2xl border border-line bg-zinc-50">
          {filtered.length === 0 ? (
            <EmptyState
              isSearching={!!search || moduleFilter !== 'ALL'}
              onReset={() => { setSearch(''); setModuleFilter('ALL') }}
              onCreate={handleCreateNew}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line">
                    {[
                      'اسم الحقل',
                      'مفتاح الحقل',
                      'النوع',
                      'الوحدة النمطية',
                      'القسم',
                      'مطلوب',
                      'الإجراءات',
                    ].map((col) => (
                      <th
                        key={col}
                        className="px-5 py-3.5 text-start text-[11px] font-semibold uppercase tracking-wider text-zinc-500"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filtered.map((field) => (
                    <FieldRow
                      key={field.id}
                      field={field}
                      onToggleActive={() => handleToggleActive(field)}
                      onDelete={() => handleDelete(field)}
                      onEdit={() => handleEdit(field)}
                      isProtected={isProtectedField(field.field_name)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {filtered.length > 0 && (
          <p className="mt-3 text-end text-xs text-zinc-500">
            عرض {filtered.length} من {optimisticFields.length} حقل
          </p>
        )}
      </div>

      {/* ── Modal ─────────────────────────────────────────────────────────── */}
      <FieldBuilderModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false)
          setEditingField(null)
        }}
        onSuccess={handleSuccess}
        initialData={editingField}
        existingSections={existingSections}
      />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  FieldRow
// ─────────────────────────────────────────────────────────────────────────────

function FieldRow({
  field,
  onToggleActive,
  onDelete,
  onEdit,
  isProtected,
}: {
  field: SystemField
  onToggleActive: () => void
  onDelete: () => void
  onEdit: () => void
  isProtected: boolean
}) {
  const typeBadgeCls = FIELD_TYPE_COLOR[field.field_type] ?? 'bg-zinc-500/15 text-zinc-700 ring-zinc-500/25'
  const moduleBadgeCls = MODULE_COLOR[field.module as CrmModule] ?? 'bg-zinc-500/15 text-zinc-700'

  return (
    <tr className="group transition-colors hover:bg-zinc-50">
      {/* Field Label */}
      <td className="px-5 py-4">
        <span className="font-medium text-ink">{field.field_label}</span>
      </td>

      {/* Field Key */}
      <td className="px-5 py-4">
        <code className="rounded bg-zinc-50 px-2 py-0.5 font-mono text-xs text-violet-700">
          {field.field_name}
        </code>
      </td>

      {/* Type badge */}
      <td className="px-5 py-4">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${typeBadgeCls}`}
        >
          {FIELD_TYPE_LABELS[field.field_type] ?? field.field_type}
        </span>
      </td>

      {/* Module */}
      <td className="px-5 py-4">
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${moduleBadgeCls}`}>
          {MODULE_LABELS[field.module] || field.module}
        </span>
      </td>

      {/* Section */}
      <td className="px-5 py-4 text-muted">{field.section_name}</td>

      {/* Required */}
      <td className="px-5 py-4">
        {field.is_required ? (
          <CheckCircle2 size={16} className="text-red-700" aria-label="Required" />
        ) : (
          <span className="text-zinc-500" aria-label="Not required">—</span>
        )}
      </td>

      {/* Actions */}
      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          {/* Edit Button */}
          <button
            onClick={onEdit}
            aria-label="Edit field"
            className="text-muted transition hover:text-ink hover:scale-110"
          >
            <Pen size={16} />
          </button>

          {/* Delete Button */}
          {isProtected ? (
            <button disabled className="text-zinc-500 cursor-not-allowed" title="حقل أساسي (لا يمكن حذفه)">
              <Trash2 size={16} />
            </button>
          ) : (
            <button
              onClick={onDelete}
              aria-label="Delete field"
              className="text-muted transition hover:text-red-600 hover:scale-110"
            >
              <Trash2 size={16} />
            </button>
          )}

          {/* Active toggle */}
          {isProtected ? (
          <span title="حقل أساسي (لا يمكن إيقافه)">
            <ToggleRight size={22} className="text-emerald-700 opacity-50 cursor-not-allowed" />
          </span>
          ) : (
            <button
              onClick={onToggleActive}
              aria-label={field.is_active ? 'Deactivate field' : 'Activate field'}
              aria-pressed={field.is_active}
              className="transition hover:scale-110"
            >
              {field.is_active ? (
                <ToggleRight size={22} className="text-emerald-700" />
              ) : (
                <ToggleLeft size={22} className="text-zinc-500" />
              )}
            </button>
          )}
        </div>
      </td>
    </tr>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  EmptyState
// ─────────────────────────────────────────────────────────────────────────────

function EmptyState({
  isSearching,
  onReset,
  onCreate,
}: {
  isSearching: boolean
  onReset: () => void
  onCreate: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 px-6 py-20 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-500/10 ring-1 ring-violet-500/20">
        <Settings2 size={28} className="text-violet-700" />
      </div>
      <div>
        <p className="font-semibold text-ink">
          {isSearching ? 'لا توجد حقول تطابق بحثك' : 'لا توجد حقول مخصصة بعد'}
        </p>
        <p className="mt-1 text-sm text-zinc-500">
          {isSearching
            ? 'حاول تعديل البحث أو فلتر الوحدة.'
            : 'أضف أول حقل مخصص للبدء ببناء نماذج ديناميكية.'}
        </p>
      </div>
      {isSearching ? (
        <button
          onClick={onReset}
          className="rounded-lg border border-line px-4 py-2 text-sm text-zinc-700 transition hover:border-zinc-300 hover:text-ink"
        >
          مسح الفلاتر
        </button>
      ) : (
        <button
          id="empty-state-create-btn"
          onClick={onCreate}
          className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-solid-hover"
        >
          <Plus size={16} />
          إضافة أول حقل
        </button>
      )}
    </div>
  )
}
