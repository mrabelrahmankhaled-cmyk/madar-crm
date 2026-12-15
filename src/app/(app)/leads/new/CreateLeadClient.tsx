'use client'

import { useEffect, useTransition, useMemo } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  X,
  Loader2,
  AlertCircle,
  User,
  Phone,
  ChevronDown,
  Calendar,
  Layers,
  ArrowRight,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createLead } from '@/app/actions/leads'
import type { SystemField, CustomFieldType, AppRole } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Predefined picklist values for base fields
// ─────────────────────────────────────────────────────────────────────────────





// ─────────────────────────────────────────────────────────────────────────────
//  Form schema
// ─────────────────────────────────────────────────────────────────────────────

const createLeadFormSchema = z.object({
  // Base fields
  lead_name:         z.string().min(2, 'Name must be at least 2 characters').trim(),
  unified_phone:     z.string().min(7, 'Phone must be at least 7 digits').trim(),
  lead_source:       z.string().optional(),
  lead_status:       z.string().optional(),
  last_contact_date: z.string().optional(),
  owner_id:          z.string().optional(),
  // Dynamic fields — string-keyed, string-value (we cast numerics in the action)
  custom: z.record(z.string(), z.string()).default({}),
})

type LeadFormValues = z.infer<typeof createLeadFormSchema>

// ─────────────────────────────────────────────────────────────────────────────
//  Shared style tokens
// ─────────────────────────────────────────────────────────────────────────────

const inputCls =
  'w-full rounded-xl border border-line bg-zinc-100 ' +
  'px-3 py-2.5 text-sm text-ink placeholder:text-zinc-500 ' +
  'outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/25 ' +
  'disabled:opacity-50'

const selectCls =
  inputCls + ' appearance-none pe-8 cursor-pointer'

const labelCls =
  'mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted'

const errorCls = 'mt-1.5 flex items-center gap-1 text-xs text-red-700'

// ─────────────────────────────────────────────────────────────────────────────
//  Helper — safely extract string[] from Json options column
// ─────────────────────────────────────────────────────────────────────────────

function getOptions(field: SystemField): string[] {
  if (!field.options || !Array.isArray(field.options)) return []
  return field.options.filter((o): o is string => typeof o === 'string')
}

// ─────────────────────────────────────────────────────────────────────────────
//  Helper — group system_fields by section_name
// ─────────────────────────────────────────────────────────────────────────────

function groupBySection(fields: SystemField[]): { name: string; fields: SystemField[], minOrder: number }[] {
  const map = new Map<string, SystemField[]>()
  for (const f of fields) {
    const section = f.section_name || 'General'
    if (!map.has(section)) map.set(section, [])
    map.get(section)!.push(f)
  }
  
  // Convert to array and calculate the minimum display_order for each section
  const grouped = Array.from(map.entries()).map(([name, groupFields]) => {
    const minOrder = Math.min(...groupFields.map(f => f.display_order))
    return { name, fields: groupFields, minOrder }
  })
  
  // Sort sections by their minOrder
  return grouped.sort((a, b) => a.minOrder - b.minOrder)
}

// ─────────────────────────────────────────────────────────────────────────────
//  DynamicFieldInput — renders the correct widget for a given field_type
// ─────────────────────────────────────────────────────────────────────────────

function DynamicFieldInput({
  field,
  formKey,
  register,
  control,
  error,
  disabled,
  profiles,
}: {
  field: SystemField
  formKey: `custom.${string}`
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: any
  error?: string
  disabled: boolean
  profiles?: { id: string; full_name: string }[]
}) {
  const options = getOptions(field)
  const type    = field.field_type as CustomFieldType

  const sharedProps = {
    id:          formKey,
    disabled,
    'aria-describedby': error ? `${formKey}-error` : undefined,
  }

  let widget: React.ReactNode

  // ── Special handling for base fields ───────────────────────────────────────
  if (field.field_name === 'owner_id' && profiles) {
    widget = (
      <div className="relative">
        <select
          {...sharedProps}
          {...register(formKey)}
          className={selectCls}
        >
          <option value="" className="bg-surface">— تعيين تلقائي لي —</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name || 'بدون اسم'}
            </option>
          ))}
        </select>
        <ChevronDown size={14} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-zinc-500" />
      </div>
    )
  } else {
    switch (type) {
      // ── Text variants ────────────────────────────────────────────────────────
    case 'MULTI_LINE':
      widget = (
        <textarea
          {...sharedProps}
          {...register(formKey)}
          placeholder={field.field_label}
          rows={3}
          className={`${inputCls} resize-y`}
        />
      )
      break

    // ── Selection (single) ───────────────────────────────────────────────────
    case 'PICKLIST':
    case 'RADIO_BUTTON':
      widget = (
        <div className="relative">
          <select
            {...sharedProps}
            {...register(formKey)}
            className={selectCls}
          >
            <option value="" className="bg-surface">— اختر —</option>
            {options.map((o) => (
              <option key={o} value={o} className="bg-surface">
                {o}
              </option>
            ))}
          </select>
          <ChevronDown
            size={14}
            className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
        </div>
      )
      break

    // ── Multi-select (checkboxes) ─────────────────────────────────────────────
    case 'MULTI_SELECT':
      widget = (
        <Controller
          name={formKey}
          control={control}
          defaultValue=""
          render={({ field: f }) => {
            const selected = f.value ? f.value.split(',').filter(Boolean) : []
            function toggle(opt: string) {
              const next = selected.includes(opt)
                ? selected.filter((s: string) => s !== opt)
                : [...selected, opt]
              f.onChange(next.join(','))
            }
            return (
              <div className="flex flex-wrap gap-2">
                {options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => toggle(opt)}
                    disabled={disabled}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      selected.includes(opt)
                        ? 'bg-primary-solid text-white'
                        : 'border border-line bg-zinc-100 text-muted hover:text-ink'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )
          }}
        />
      )
      break

    // ── Checkbox ──────────────────────────────────────────────────────────────
    case 'CHECKBOX':
      widget = (
        <Controller
          name={formKey}
          control={control}
          defaultValue=""
          render={({ field: f }) => (
            <label className="flex cursor-pointer items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={f.value === 'true'}
                onClick={() => f.onChange(f.value === 'true' ? 'false' : 'true')}
                disabled={disabled}
                className={`relative h-5 w-9 rounded-full transition-colors ${
                  f.value === 'true' ? 'bg-primary' : 'bg-zinc-100'
                }`}
              >
                <span
                  className={`absolute top-0.5 start-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    f.value === 'true' ? '-translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className="text-sm text-zinc-700">{field.field_label}</span>
            </label>
          )}
        />
      )
      break

    // ── Date ──────────────────────────────────────────────────────────────────
    case 'DATE':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="date"
          className={`${inputCls} [color-scheme:light]`}
        />
      )
      break

    case 'DATETIME':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="datetime-local"
          className={`${inputCls} [color-scheme:light]`}
        />
      )
      break

    // ── Numeric ───────────────────────────────────────────────────────────────
    case 'NUMBER':
    case 'LONG_INT':
    case 'AUTO_NUMBER':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="number"
          step="1"
          placeholder="0"
          className={inputCls}
          readOnly={type === 'AUTO_NUMBER'}
        />
      )
      break

    case 'DECIMAL':
    case 'CURRENCY':
    case 'PERCENTAGE':
      widget = (
        <div className="relative">
          {type === 'CURRENCY' && (
            <span className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
              $
            </span>
          )}
          {type === 'PERCENTAGE' && (
            <span className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-500">
              %
            </span>
          )}
          <input
            {...sharedProps}
            {...register(formKey)}
            type="number"
            step={type === 'DECIMAL' || type === 'CURRENCY' ? '0.01' : '0.01'}
            min={type === 'PERCENTAGE' ? '0' : undefined}
            max={type === 'PERCENTAGE' ? '100' : undefined}
            placeholder="0.00"
            className={`${inputCls} ${type === 'CURRENCY' ? 'ps-7' : ''} ${type === 'PERCENTAGE' ? 'pe-7' : ''}`}
          />
        </div>
      )
      break

    // ── URL ───────────────────────────────────────────────────────────────────
    case 'URL':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="url"
          placeholder="https://"
          className={inputCls}
        />
      )
      break

    // ── Email ─────────────────────────────────────────────────────────────────
    case 'EMAIL':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="email"
          placeholder="email@example.com"
          className={inputCls}
        />
      )
      break

    // ── Phone ─────────────────────────────────────────────────────────────────
    case 'PHONE':
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="tel"
          placeholder="+1 234 567 8900"
          className={inputCls}
        />
      )
      break

    // ── File / Image (text stub) ──────────────────────────────────────────────
    case 'FILE_UPLOAD':
    case 'IMAGE_UPLOAD':
      widget = (
        <div className="flex items-center justify-center rounded-xl border border-dashed border-line bg-zinc-50 py-4 text-xs text-zinc-500">
          رفع الملفات — قريباً
        </div>
      )
      break

    // ── LOOKUP / SINGLE_LINE / default ────────────────────────────────────────
    default:
      widget = (
        <input
          {...sharedProps}
          {...register(formKey)}
          type="text"
          placeholder={field.field_label}
          className={inputCls}
        />
      )
  }
  }

  // Don't render a label for CHECKBOX (it renders its own inline)
  if (type === 'CHECKBOX') {
    return (
      <div>
        {widget}
        {error && (
          <p id={`${formKey}-error`} className={errorCls} role="alert">
            <AlertCircle size={12} />
            {error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div>
      <label htmlFor={formKey} className={labelCls}>
        {field.field_label}
        {field.is_required && <span className="ms-1 text-red-700">*</span>}
      </label>
      {widget}
      {error && (
        <p id={`${formKey}-error`} className={errorCls} role="alert">
          <AlertCircle size={12} />
          {error}
        </p>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  CreateLeadClient
// ─────────────────────────────────────────────────────────────────────────────

export default function CreateLeadClient({
  systemFields,
  userRole,
  profiles,
  currentUser,
  canTransfer = false,
}: {
  systemFields: SystemField[]
  userRole: AppRole
  profiles: { id: string; full_name: string }[]
  currentUser: { id: string; full_name: string; role: string; data_scope_level?: string }
  canTransfer?: boolean
}) {
  const router = useRouter()
  const [isBusy, startTransition] = useTransition()
  
  const sections = useMemo(() => groupBySection(systemFields), [systemFields])

  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    formState: { errors },
  } = useForm<LeadFormValues>({
    resolver: zodResolver(createLeadFormSchema),
    defaultValues: {
      lead_name: '',
      unified_phone: '',
      lead_status: 'عميل جديد',
      custom: {},
      owner_id: !canTransfer ? currentUser.id : '',
    },
  })

  function onSubmit(values: LeadFormValues) {
    startTransition(async () => {
      const baseData = {
        lead_name:         values.lead_name,
        unified_phone:     values.unified_phone,
        lead_source:       values.lead_source || null,
        lead_status:       values.lead_status?.trim() || 'عميل جديد',
        last_contact_date: values.last_contact_date || null,
        owner_id:          (!canTransfer) ? currentUser.id : (values.owner_id || undefined),
      }

      const result = await createLead(baseData, values.custom ?? {})

      if (!result.success) {
        if (result.fieldErrors) {
          for (const [key, msgs] of Object.entries(result.fieldErrors)) {
            setError(key as keyof LeadFormValues, {
              type: 'server',
              message: msgs[0],
            })
          }
        } else {
          setError('root', { type: 'server', message: result.error })
        }
        return
      }

      reset()
      router.push('/leads')
      router.refresh()
    })
  }

  return (
    <div className="mx-auto max-w-4xl py-8">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="h-[2px] w-full bg-primary shrink-0" />

        <div className="border-b border-line px-8 py-6">
          <h2 className="text-xl font-bold text-ink">إضافة عميل جديد</h2>
          <p className="mt-1 text-sm text-muted">بيانات العميل المحتمل الجديد</p>
        </div>

        <div className="px-8 py-6">
          <form
            id="create-lead-form"
            onSubmit={handleSubmit(onSubmit)}
            noValidate
          >
            {errors.root && (
              <div className="mb-6 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                <AlertCircle size={15} className="shrink-0" />
                {errors.root.message}
              </div>
            )}

            {sections.map((section) => (
              <fieldset key={section.name} className="mb-8">
                <legend className="mb-6 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary-ink">
                  <Layers size={13} />
                  {section.name}
                </legend>

                <div className="grid grid-cols-2 gap-6">
                  {section.fields.map((field) => {
                    const isBaseField = ['lead_name', 'unified_phone', 'lead_source', 'lead_status', 'last_contact_date', 'owner_id'].includes(field.field_name)
                    const formKey = (isBaseField ? field.field_name : `custom.${field.field_name}`) as `custom.${string}`
                    
                    // owner_id logic
                    if (field.field_name === 'owner_id' && !canTransfer) {
                      return null // Hide owner field if user lacks transfer permission
                    }

                    const fieldErr = isBaseField 
                      ? (errors as Record<string, { message?: string }>)[field.field_name]?.message
                      : (errors.custom as Record<string, { message?: string }> | undefined)?.[field.field_name]?.message

                    // Full-width for certain types
                    const fullWidth =
                      field.field_type === 'MULTI_LINE' ||
                      field.field_type === 'MULTI_SELECT' ||
                      field.field_type === 'CHECKBOX' ||
                      field.field_type === 'FILE_UPLOAD' ||
                      field.field_type === 'IMAGE_UPLOAD' ||
                      field.field_type === 'SINGLE_LINE' || // Base fields like lead_name usually span 2 cols
                      field.field_type === 'PHONE'          // unified_phone spans 2 cols

                    return (
                      <div
                        key={field.id}
                        className={fullWidth ? 'col-span-2' : ''}
                      >
                        <DynamicFieldInput
                          field={field}
                          formKey={formKey}
                          register={register}
                          control={control}
                          error={fieldErr}
                          disabled={isBusy}
                          profiles={field.field_name === 'owner_id' ? profiles : undefined}
                        />
                      </div>
                    )
                  })}
                </div>
              </fieldset>
            ))}

            {/* No custom fields notice */}
            {sections.length === 0 && (
              <div className="mb-4 rounded-xl border border-dashed border-line bg-zinc-50 px-5 py-4 text-center text-xs text-zinc-500">
                لا توجد حقول مخصصة. اذهب إلى{' '}
                <strong className="text-primary-ink">
                  الإعدادات → منشئ الحقول
                </strong>{' '}
                لإضافة حقول ديناميكية.
              </div>
            )}
          </form>
        </div>

        {/* ── Footer ────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-end gap-4 border-t border-line bg-canvas/50 px-8 py-5">
          <Link prefetch={false}
            href="/leads"
            className="rounded-xl px-5 py-2.5 text-sm font-semibold text-muted transition hover:bg-zinc-50 hover:text-ink"
          >
            إلغاء
          </Link>
          <button
            type="submit"
            form="create-lead-form"
            id="submit-lead-btn"
            disabled={isBusy}
            className="flex min-w-[160px] items-center justify-center gap-2 rounded-xl bg-primary-solid px-8 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                جاري الإضافة...
              </>
            ) : (
              'حفظ وإضافة العميل'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
