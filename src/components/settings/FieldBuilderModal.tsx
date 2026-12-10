'use client'

import { useEffect, useTransition, useState } from 'react'
import { useForm, useFieldArray, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  X,
  Plus,
  Trash2,
  Loader2,
  ChevronDown,
  AlertCircle,
  GripVertical,
  Save,
} from 'lucide-react'
import {
  createFieldSchema,
  CRM_MODULES,
  OPTION_FIELD_TYPES,
  requiresOptions,
  labelToFieldName,
  type CreateFieldInput,
} from '@/lib/validations/field.schema'
import { createSystemField, updateSystemField } from '@/app/actions/fields'
import type { CustomFieldType, SystemField, CrmModule } from '@/types/database'

// ─────────────────────────────────────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────────────────────────────────────

/** Human-readable labels for each ENUM value */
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

/** Grouped field types for the <select> optgroup layout */
const FIELD_TYPE_GROUPS: { label: string; types: CustomFieldType[] }[] = [
  { label: 'النصوص', types: ['SINGLE_LINE', 'MULTI_LINE', 'EMAIL', 'PHONE', 'URL'] },
  { label: 'الخيارات', types: ['PICKLIST', 'MULTI_SELECT', 'RADIO_BUTTON', 'CHECKBOX'] },
  { label: 'التاريخ والوقت', types: ['DATE', 'DATETIME'] },
  { label: 'الأرقام', types: ['NUMBER', 'LONG_INT', 'DECIMAL', 'CURRENCY', 'PERCENTAGE', 'AUTO_NUMBER'] },
  { label: 'الوسائط والعلاقات', types: ['FILE_UPLOAD', 'IMAGE_UPLOAD', 'LOOKUP'] },
]

const MODULE_LABELS: Record<string, string> = {
  LEADS: 'العملاء المحتملون',
  CONTACTS: 'جهات الاتصال',
  DEALS: 'الصفقات',
  ACCOUNTS: 'الحسابات',
}

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────

interface FieldBuilderModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  initialData?: SystemField | null
  defaultFieldType?: CustomFieldType
  defaultSectionName?: string
  existingSections?: string[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  Shared input / label style tokens
// ─────────────────────────────────────────────────────────────────────────────

const inputCls =
  'w-full rounded-lg border border-line bg-zinc-50 px-3 py-2.5 text-sm text-ink ' +
  'placeholder:text-zinc-500 outline-none transition-all duration-150 ' +
  'focus:border-violet-500 focus:ring-1 focus:ring-violet-500/50 ' +
  'disabled:cursor-not-allowed disabled:opacity-50'

const labelCls = 'mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted'

const errorCls = 'mt-1.5 flex items-center gap-1 text-xs text-red-700'

// ─────────────────────────────────────────────────────────────────────────────
//  Component
// ─────────────────────────────────────────────────────────────────────────────

export default function FieldBuilderModal({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  defaultFieldType = 'SINGLE_LINE',
  defaultSectionName = 'General',
  existingSections = [],
}: FieldBuilderModalProps) {
  const [isPending, startTransition] = useTransition()
  const [isNewSection, setIsNewSection] = useState(false)

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateFieldInput>({
    // Cast needed because zodResolver types diverge slightly between
    // @hookform/resolvers v3 and react-hook-form v7 for schemas with .default()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(createFieldSchema) as any,
    defaultValues: {
      module: 'LEADS',
      section_name: defaultSectionName,
      display_order: 0,
      field_type: defaultFieldType,
      is_required: false,
      is_active: true,
      options: [],
    },
  })

  // When initialData changes, reset form
  useEffect(() => {
    if (initialData) {
      reset({
        module: initialData.module as CrmModule,
        field_name: initialData.field_name,
        field_label: initialData.field_label,
        field_type: initialData.field_type as CustomFieldType,
        section_name: initialData.section_name || 'General',
        display_order: initialData.display_order,
        is_required: initialData.is_required,
        is_active: initialData.is_active,
        // Convert JSON array of strings to objects for useFieldArray
        options: Array.isArray(initialData.options)
          ? initialData.options.map((opt) => ({ value: String(opt) }))
          : [],
      })
    } else {
      reset({
        module: 'LEADS',
        section_name: defaultSectionName,
        display_order: 0,
        field_type: defaultFieldType,
        is_required: false,
        is_active: true,
        options: [],
        field_label: '',
        field_name: '',
      })
    }
  }, [initialData, reset, isOpen, defaultFieldType, defaultSectionName])

  // Initialize new section state based on existing sections
  useEffect(() => {
    if (isOpen) {
      setIsNewSection(existingSections.length === 0)
    }
  }, [isOpen, existingSections.length])

  // Dynamic options array (for PICKLIST / MULTI_SELECT / RADIO_BUTTON)
  const { fields: optionFields, append, remove } = useFieldArray({
    control,
    name: 'options',
  })

  // Watched values
  const watchedLabel    = watch('field_label')
  const watchedType     = watch('field_type')
  const watchedSection  = watch('section_name')
  const showOptions     = watchedType ? requiresOptions(watchedType) : false

  // Auto-generate field_name from field_label (but only if user hasn't touched it and we aren't editing)
  useEffect(() => {
    if (!initialData && watchedLabel !== undefined && watchedLabel.length > 0) {
      const generated = labelToFieldName(watchedLabel)
      setValue('field_name', generated, { shouldValidate: false })
    }
  }, [watchedLabel, setValue, initialData])

  // Reset options when type changes away from option-requiring types
  useEffect(() => {
    if (watchedType && !requiresOptions(watchedType)) {
      setValue('options', [])
    }
  }, [watchedType, setValue])

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) handleClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  function handleClose() {
    if (isPending || isSubmitting) return
    reset()
    onClose()
  }

  async function onSubmit(data: CreateFieldInput) {
    startTransition(async () => {
      const result = initialData
        ? await updateSystemField(initialData.id, data)
        : await createSystemField(data)

      if (!result.success) {
        // Map server-side field errors back to react-hook-form
        if (result.fieldErrors) {
          for (const [field, messages] of Object.entries(result.fieldErrors)) {
            setError(field as keyof CreateFieldInput, {
              type: 'server',
              message: messages[0],
            })
          }
        } else {
          setError('root', { type: 'server', message: result.error })
        }
        return
      }

      reset()
      onSuccess()
    })
  }

  const isBusy = isPending || isSubmitting

  if (!isOpen) return null

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      aria-modal="true"
      role="dialog"
      aria-labelledby="modal-title"
    >
      {/* Dim overlay */}
      <div
        className="absolute inset-0 bg-zinc-900/40 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-zinc-900/10">

        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2
              id="modal-title"
              className="text-lg font-semibold text-ink"
            >
              {initialData ? 'تعديل الحقل' : 'إضافة حقل جديد'}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {initialData ? 'تحديث إعدادات الحقل المخصص.' : 'تعريف حقل ديناميكي جديد للوحدة النمطية.'}
            </p>
          </div>
          <button
            onClick={handleClose}
            disabled={isBusy}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-zinc-100 hover:text-ink disabled:pointer-events-none"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── Scrollable body ───────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <form
            id="create-field-form"
            onSubmit={handleSubmit(onSubmit)}
            noValidate
          >
            {/* Root / server error */}
            {errors.root && (
              <div className="mb-5 flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                <AlertCircle size={16} className="shrink-0" />
                {errors.root.message}
              </div>
            )}

            {/* ── Section 1: Basic Info ─────────────────────────────────── */}
            <fieldset className="mb-6">
              <legend className="mb-4 text-xs font-bold uppercase tracking-widest text-violet-700">
                المعلومات الأساسية
              </legend>

              <div className="grid grid-cols-2 gap-4">

                {/* Field Label */}
                <div className="col-span-2">
                  <label htmlFor="field_label" className={labelCls}>
                    اسم الحقل <span className="text-red-700">*</span>
                  </label>
                  <input
                    id="field_label"
                    type="text"
                    placeholder="مثال: المسمى الوظيفي"
                    className={inputCls}
                    aria-describedby={errors.field_label ? 'field_label-error' : undefined}
                    {...register('field_label')}
                  />
                  {errors.field_label && (
                    <p id="field_label-error" className={errorCls} role="alert">
                      <AlertCircle size={12} />
                      {errors.field_label.message}
                    </p>
                  )}
                </div>

                {/* Field Name (auto-generated, editable) */}
                <div className="col-span-2">
                  <label htmlFor="field_name" className={labelCls}>
                    مفتاح الحقل{' '}
                    <span className="ml-1 font-normal normal-case text-zinc-500">
                      — يتم إنشاؤه تلقائياً، ويجب أن يكون فريداً
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      id="field_name"
                      type="text"
                      placeholder="job_title"
                      className={`${inputCls} font-mono text-violet-700 disabled:opacity-50 disabled:bg-zinc-50 disabled:text-muted`}
                      disabled={!!initialData || isBusy}
                      aria-describedby={errors.field_name ? 'field_name-error' : 'field_name-hint'}
                      {...register('field_name')}
                    />
                  </div>
                  {errors.field_name ? (
                    <p id="field_name-error" className={errorCls} role="alert">
                      <AlertCircle size={12} />
                      {errors.field_name.message}
                    </p>
                  ) : (
                    <p id="field_name-hint" className="mt-1.5 text-[11px] text-zinc-500">
                      {initialData ? 'لا يمكن تعديل مفتاح الحقل بعد إنشائه لحماية البيانات.' : 'استخدم أحرف إنجليزية وأرقام وشرطة سفلية فقط.'}
                    </p>
                  )}
                </div>

                {/* Module */}
                <div>
                  <label htmlFor="module" className={labelCls}>
                    الوحدة النمطية
                  </label>
                  <div className="relative">
                    <select
                      id="module"
                      className={`${inputCls} appearance-none pe-8`}
                      {...register('module')}
                    >
                      {CRM_MODULES.map((m) => (
                        <option key={m} value={m} className="bg-surface">
                          {MODULE_LABELS[m] || m}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={14}
                      className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted"
                    />
                  </div>
                </div>

                {/* Section Name */}
                <div>
                  <label htmlFor="section_name" className={labelCls}>
                    القسم / المجموعة
                  </label>
                  
                  {existingSections.length > 0 && !isNewSection ? (
                    <div className="relative">
                      <select
                        id="section_name_select"
                        className={`${inputCls} appearance-none pe-8`}
                        value={watchedSection || ''}
                        onChange={(e) => {
                          if (e.target.value === '__NEW__') {
                            setIsNewSection(true)
                            setValue('section_name', '')
                          } else {
                            setValue('section_name', e.target.value)
                          }
                        }}
                      >
                        <option value="" disabled className="bg-surface">— اختر قسم —</option>
                        {existingSections.map((s) => (
                          <option key={s} value={s} className="bg-surface">{s}</option>
                        ))}
                        <option value="__NEW__" className="bg-surface text-violet-700 font-bold">+ إضافة قسم جديد...</option>
                      </select>
                      <ChevronDown
                        size={14}
                        className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted"
                      />
                    </div>
                  ) : (
                    <div>
                      <input
                        id="section_name"
                        type="text"
                        placeholder="أدخل اسم القسم الجديد"
                        className={inputCls}
                        {...register('section_name')}
                      />
                      {existingSections.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsNewSection(false)
                            setValue('section_name', existingSections[0] || 'General')
                          }}
                          className="mt-2 text-[11px] font-semibold text-violet-700 hover:text-violet-700 transition"
                        >
                          ← العودة لاختيار قسم موجود
                        </button>
                      )}
                    </div>
                  )}

                  {errors.section_name && (
                    <p className={errorCls} role="alert">
                      <AlertCircle size={12} />
                      {errors.section_name.message}
                    </p>
                  )}
                </div>

              </div>
            </fieldset>

            {/* ── Section 2: Field Configuration ───────────────────────── */}
            <fieldset className="mb-6">
              <legend className="mb-4 text-xs font-bold uppercase tracking-widest text-violet-700">
                إعدادات الحقل
              </legend>

              <div className="grid grid-cols-2 gap-4">

                {/* Field Type */}
                <div className="col-span-2">
                  <label htmlFor="field_type" className={labelCls}>
                    نوع الحقل <span className="text-red-700">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="field_type"
                      className={`${inputCls} appearance-none pe-8`}
                      aria-describedby={errors.field_type ? 'field_type-error' : undefined}
                      {...register('field_type')}
                    >
                      <option value="" disabled className="bg-surface">
                        — اختر النوع —
                      </option>
                      {FIELD_TYPE_GROUPS.map((group) => (
                        <optgroup
                          key={group.label}
                          label={group.label}
                          className="bg-surface"
                        >
                          {group.types.map((type) => (
                            <option key={type} value={type} className="bg-surface">
                              {FIELD_TYPE_LABELS[type]}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <ChevronDown
                      size={14}
                      className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted"
                    />
                  </div>
                  {errors.field_type && (
                    <p id="field_type-error" className={errorCls} role="alert">
                      <AlertCircle size={12} />
                      {errors.field_type.message}
                    </p>
                  )}
                  {/* Show badge pill for the currently selected type */}
                  {watchedType && (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-violet-500/30">
                        {FIELD_TYPE_LABELS[watchedType] || watchedType}
                      </span>
                      {(OPTION_FIELD_TYPES as readonly string[]).includes(watchedType) && (
                        <span className="text-xs text-amber-700">
                          ↳ مطلوب إدخال الخيارات
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Display Order */}
                <div>
                  <label htmlFor="display_order" className={labelCls}>
                    ترتيب العرض
                  </label>
                  <input
                    id="display_order"
                    type="number"
                    min={0}
                    className={inputCls}
                    {...register('display_order', { valueAsNumber: true })}
                  />
                  {errors.display_order && (
                    <p className={errorCls} role="alert">
                      <AlertCircle size={12} />
                      {errors.display_order.message}
                    </p>
                  )}
                </div>

                {/* Toggles */}
                <div className="flex flex-col justify-center gap-3 pt-1">
                  <Controller
                    name="is_required"
                    control={control}
                    render={({ field }) => (
                      <label
                        htmlFor="is_required"
                        className="flex cursor-pointer items-center gap-3"
                      >
                        <button
                          id="is_required"
                          type="button"
                          role="switch"
                          aria-checked={field.value}
                          onClick={() => field.onChange(!field.value)}
                          className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${
                            field.value ? 'bg-violet-500' : 'bg-zinc-100'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 start-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              field.value ? '-translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <span className="text-sm text-zinc-700">
                          حقل مطلوب
                        </span>
                      </label>
                    )}
                  />
                  <Controller
                    name="is_active"
                    control={control}
                    render={({ field }) => (
                      <label
                        htmlFor="is_active"
                        className="flex cursor-pointer items-center gap-3"
                      >
                        <button
                          id="is_active"
                          type="button"
                          role="switch"
                          aria-checked={field.value}
                          onClick={() => field.onChange(!field.value)}
                          className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${
                            field.value ? 'bg-emerald-500' : 'bg-zinc-100'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 start-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              field.value ? '-translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <span className="text-sm text-zinc-700">
                          نشط (مرئي في النماذج)
                        </span>
                      </label>
                    )}
                  />
                </div>

              </div>
            </fieldset>

            {/* ── Section 3: Options (conditional) ─────────────────────── */}
            {showOptions && (
              <fieldset className="mb-2">
                <legend className="mb-1 text-xs font-bold uppercase tracking-widest text-amber-700">
                  خيارات القائمة المنسدلة{' '}
                  <span className="ml-1 font-normal normal-case text-zinc-500">
                    — خيار واحد مطلوب على الأقل
                  </span>
                </legend>

                {errors.options && !Array.isArray(errors.options) && (
                  <p className={`${errorCls} mb-3`} role="alert">
                    <AlertCircle size={12} />
                    {(errors.options as { message?: string }).message}
                  </p>
                )}

                <div className="space-y-2">
                  {optionFields.map((field, index) => (
                    <div key={field.id} className="flex items-center gap-2">
                      <GripVertical
                        size={16}
                        className="shrink-0 cursor-grab text-zinc-500"
                        aria-hidden="true"
                      />
                      <input
                        id={`option-${index}`}
                        type="text"
                        placeholder={`الخيار ${index + 1}`}
                        className={inputCls}
                        aria-label={`Option ${index + 1}`}
                        {...register(`options.${index}.value`)}
                      />
                      {errors.options?.[index]?.value && (
                        <span className="shrink-0 text-xs text-red-700">
                          {errors.options[index]?.value?.message}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        aria-label={`Remove option ${index + 1}`}
                        className="shrink-0 rounded-lg p-1.5 text-zinc-500 transition hover:bg-red-500/20 hover:text-red-700"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  id="add-option-btn"
                  onClick={() => append({ value: '' })}
                  className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 text-sm text-muted transition hover:border-violet-500/50 hover:text-violet-700"
                >
                  <Plus size={15} />
                  إضافة خيار
                </button>
              </fieldset>
            )}
          </form>
        </div>

        {/* ── Footer ────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={isBusy}
            className="rounded-lg px-4 py-2 text-sm text-muted transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none"
          >
            إلغاء
          </button>
          <button
            type="submit"
            form="create-field-form"
            disabled={isBusy}
            id="submit-field-btn"
            className="flex min-w-[130px] items-center justify-center gap-2 rounded-lg bg-primary-solid px-5 py-2 text-sm font-semibold text-white transition hover:bg-primary-solid-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? (
              <>
                {isBusy && <Loader2 size={16} className="animate-spin" />}
                جاري الحفظ...
              </>
            ) : (
              <>
                {initialData ? <Save size={15} /> : <Plus size={15} />}
                {initialData ? 'حفظ التغييرات' : 'إضافة الحقل'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
