'use client'

import {
  useState,
  useCallback,
  useRef,
  useTransition,
  useMemo,
} from 'react'
import Link from 'next/link'
import Papa from 'papaparse'
import { readFirstSheet } from '@/lib/import/readExcel'
import {
  Upload,
  FileText,
  ArrowRight,
  ArrowLeft,
  Check,
  X,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Phone,
  ChevronDown,
  Users,
  CheckCircle2,
  RefreshCw,
  TrendingUp,
  Zap,
} from 'lucide-react'
import { bulkImportLeads } from '@/app/actions/import'
import { normalizePhoneNumber, normalizeDate } from '@/lib/utils/phone'
import type { SystemField } from '@/types/database'
import type { ImportLeadRow, ImportResult } from '@/app/actions/import'

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────

type WizardStep = 1 | 2 | 3 | 4

/** column mapping: crmFieldKey → csvHeader (or '__skip__') */
type ColumnMapping = Record<string, string>

// ─────────────────────────────────────────────────────────────────────────────
//  Base CRM fields always available in the mapper
// ─────────────────────────────────────────────────────────────────────────────

interface CrmOption {
  value:    string
  label:    string
  group:    string
  required?: boolean
}

const BASE_CRM_OPTIONS: CrmOption[] = [
  { value: 'lead_name',         label: 'اسم العميل',      group: 'الحقول الأساسية', required: true },
  { value: 'unified_phone',     label: 'الهاتف الموحد',      group: 'الحقول الأساسية', required: true },
  { value: 'lead_source',       label: 'مصدر العميل',        group: 'الحقول الأساسية' },
  { value: 'lead_status',       label: 'حالة العميل',        group: 'الحقول الأساسية' },
  { value: 'last_contact_date', label: 'تاريخ آخر اتصال',  group: 'الحقول الأساسية' },
  { value: 'notes',             label: 'الملاحظات',       group: 'الحقول الأساسية' },
  { value: 'assigned_rep_name', label: 'اسم الموظف المسؤول', group: 'تعيين المسؤول' },
]

// ─────────────────────────────────────────────────────────────────────────────
//  Smart Auto-Map (Dictionary-based)
// ─────────────────────────────────────────────────────────────────────────────

const SMART_DICTIONARY: Record<string, string[]> = {
  'lead_name': ['الاسم', 'اسم العميل', 'العميل', 'name', 'full name', 'client name'],
  'unified_phone': ['الهاتف', 'رقم الهاتف', 'الموبايل', 'تليفون', 'phone', 'mobile', 'phone number'],
  'assigned_rep_name': ['الموظف', 'المسؤول', 'اسم الموظف', 'assigned to', 'owner', 'assigned_rep_name'],
  'lead_source': ['المصدر', 'مصدر العميل', 'source', 'lead source', 'channel'],
  'lead_status': ['الحالة', 'حالة العميل', 'status', 'lead status', 'state'],
  'last_contact_date': ['التاريخ', 'تاريخ', 'تاريخ الاتصال', 'date', 'last contact', 'contact date'],
  'notes': ['الملاحظات', 'ملاحظات', 'ملاحظة', 'notes', 'note', 'comment']
}

function normalizeStr(s: string) {
  return s.toLowerCase().replace(/[\s_\-().]/g, '')
}

function findBestMatchHeader(crmKey: string, crmLabel: string, headers: string[]): string | undefined {
  // 1. Check exact dict match (normalized)
  const synonyms = SMART_DICTIONARY[crmKey] || []
  const allSynonyms = [...synonyms, crmLabel].map(normalizeStr)
  
  for (const h of headers) {
    const normH = normalizeStr(h)
    if (allSynonyms.includes(normH) || allSynonyms.some(syn => normH.includes(syn))) {
      return h
    }
  }

  // 2. Fallback for custom fields (e.g. custom.company_name)
  if (crmKey.startsWith('custom.')) {
    const fieldName = crmKey.slice(7)
    for (const h of headers) {
      const normH = normalizeStr(h)
      if (normH === normalizeStr(fieldName) || normH === normalizeStr(crmLabel)) return h
    }
  }

  return undefined
}

// ─────────────────────────────────────────────────────────────────────────────
//  Build ImportLeadRow[] from raw data + mapping
// ─────────────────────────────────────────────────────────────────────────────

function buildMappedRows(
  csvRows: Record<string, any>[],
  mapping: ColumnMapping,
  fallbacks: Record<string, string>,
): ImportLeadRow[] {
  return csvRows.map((row) => {
    const lead: ImportLeadRow = {
      lead_name:         '',
      unified_phone:     '',
      lead_source:       null,
      lead_status:       null,
      last_contact_date: null,
      notes:             null,
      assigned_rep_name: null,
      custom_data:       {},
    }

    const allKeys = Array.from(new Set([...Object.keys(mapping), ...Object.keys(fallbacks)]))

    for (const crmKey of allKeys) {
      const csvHeader = mapping[crmKey]
      const isSkipped = !csvHeader || csvHeader === '__skip__'
      
      let rawStr = ''
      if (!isSkipped) {
        const rawVal = row[csvHeader]
        rawStr = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : ''
      }
      
      if (!rawStr && fallbacks[crmKey]) {
        rawStr = fallbacks[crmKey].trim()
      }

      if (!rawStr) continue

      switch (crmKey) {
        case 'lead_name':
          lead.lead_name = rawStr
          break
        case 'unified_phone':
          lead.unified_phone = normalizePhoneNumber(rawStr)
          break
        case 'lead_source':
          lead.lead_source = rawStr || null
          break
        case 'lead_status':
          lead.lead_status = rawStr || null
          break
        case 'last_contact_date':
          lead.last_contact_date = normalizeDate(rawStr) || null
          break
        case 'notes':
          lead.notes = rawStr || null
          break
        case 'assigned_rep_name':
          lead.assigned_rep_name = rawStr || null
          break
        default:
          if (crmKey.startsWith('custom.')) {
            const fieldName = crmKey.slice(7)
            lead.custom_data[fieldName] = rawStr
          }
      }
    }

    return lead
  })
}

// ─────────────────────────────────────────────────────────────────────────────
//  Shared style tokens
// ─────────────────────────────────────────────────────────────────────────────

const selectCls =
  'w-full rounded-lg border border-line bg-zinc-100 ' +
  'px-3 py-2 text-sm text-ink outline-none appearance-none ' +
  'transition focus:border-primary focus:ring-1 focus:ring-primary/25 ' +
  'disabled:opacity-50 cursor-pointer max-w-[250px]'

// ─────────────────────────────────────────────────────────────────────────────
//  Step Progress Indicator
// ─────────────────────────────────────────────────────────────────────────────

const STEPS = [
  { n: 1, label: 'رفع الملف',   icon: <Upload    size={14} /> },
  { n: 2, label: 'ربط الحقول',   icon: <ArrowRight size={14} /> },
  { n: 3, label: 'مراجعة',       icon: <FileText  size={14} /> },
  { n: 4, label: 'النتيجة',        icon: <Check     size={14} /> },
] as const

function StepBar({ current }: { current: WizardStep }) {
  return (
    <div className="flex items-center gap-0">
      {STEPS.map((s, idx) => {
        const done    = current > s.n
        const active  = current === s.n
        const isLast  = idx === STEPS.length - 1

        return (
          <div key={s.n} className="flex items-center">
            {/* Circle */}
            <div
              className={[
                'flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold transition-all',
                done   ? 'bg-primary-solid text-white'
                       : active ? 'bg-primary/15 text-primary-ink ring-2 ring-primary/50'
                                : 'bg-zinc-100 text-zinc-500',
              ].join(' ')}
            >
              {done ? <Check size={14} /> : s.icon}
            </div>

            {/* Label */}
            <span
              className={[
                'ms-2 hidden text-xs font-semibold sm:block transition-colors',
                active ? 'text-primary-ink' : done ? 'text-muted' : 'text-zinc-500',
              ].join(' ')}
            >
              {s.label}
            </span>

            {/* Connector */}
            {!isLast && (
              <div
                className={[
                  'mx-3 h-px w-12 transition-colors',
                  done ? 'bg-primary/50' : 'bg-zinc-100',
                ].join(' ')}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main Wizard Component
// ─────────────────────────────────────────────────────────────────────────────

interface ImportWizardClientProps {
  systemFields: SystemField[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  Chunking for the import upload
// ─────────────────────────────────────────────────────────────────────────────

/** Target size of one import request (UTF-8 bytes); the server limit is 2 MB. */
const IMPORT_CHUNK_BYTES = 1_000_000
/** Hard cap on rows per request (the server refuses more). */
const IMPORT_CHUNK_MAX_ROWS = 1500

/** Splits rows into chunks of at most ~1 MB of JSON (Arabic = 2 bytes/char). */
function chunkRowsBySize<T>(rows: T[]): T[][] {
  const enc = new TextEncoder()
  const chunks: T[][] = []
  let current: T[] = []
  let size = 2
  for (const row of rows) {
    const rowBytes = enc.encode(JSON.stringify(row)).length + 1
    if (current.length > 0 && (size + rowBytes > IMPORT_CHUNK_BYTES || current.length >= IMPORT_CHUNK_MAX_ROWS)) {
      chunks.push(current)
      current = []
      size = 2
    }
    current.push(row)
    size += rowBytes
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

export default function ImportWizardClient({ systemFields }: ImportWizardClientProps) {
  const [step, setStep]               = useState<WizardStep>(1)
  const [isDragging, setIsDragging]   = useState(false)
  const [fileName, setFileName]       = useState('')
  const [csvHeaders, setCsvHeaders]   = useState<string[]>([])
  const [csvRows, setCsvRows]         = useState<Record<string, any>[]>([])
  const [mapping, setMapping]         = useState<ColumnMapping>({})
  const [fallbacks, setFallbacks]     = useState<Record<string, string>>({})
  const [previewPage, setPreviewPage] = useState(0)
  const [importResult, setResult]     = useState<ImportResult | null>(null)
  const [parseError, setParseError]   = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [isPending, startTransition] = useTransition()
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)

  // ── Build CRM options list from base + system fields ──────────────────────
  const crmOptions = useMemo<CrmOption[]>(() => {
    // Clone base options so we can modify labels
    const options = BASE_CRM_OPTIONS.map(opt => ({ ...opt }))
    const baseKeys = options.map(opt => opt.value)

    // Override base labels if they exist in systemFields
    options.forEach(opt => {
      const sysField = systemFields.find(f => f.field_name === opt.value)
      if (sysField) {
        opt.label = sysField.field_label
      }
    })

    // Add only actual custom fields (not base ones)
    const customOptions = systemFields
      .filter((f) => !baseKeys.includes(f.field_name))
      .map((f) => ({
        value: `custom.${f.field_name}`,
        label: f.field_label,
        group: f.section_name || 'حقول مخصصة',
      }))

    return [...options, ...customOptions]
  }, [systemFields])

  // ── Validation: are required fields mapped? ────────────────────────────────
  // Only phone is strictly required to be mapped; name can fallback to default.
  const hasPhone      = mapping['unified_phone'] && mapping['unified_phone'] !== '__skip__'
  const canPreview    = hasPhone

  // ── Mapped + normalised rows for preview ──────────────────────────────────
  const mappedRows = useMemo(
    () => buildMappedRows(csvRows, mapping, fallbacks),
    [csvRows, mapping, fallbacks],
  )
  const validMappedRows   = mappedRows.filter((r) => r.unified_phone)
  const invalidMappedRows = mappedRows.length - validMappedRows.length

  // ────────────────────────────────────────────────────────────────────────────
  //  STEP 1: File parsing
  // ────────────────────────────────────────────────────────────────────────────

  function handleFile(file: File) {
    if (!file.name.match(/\.(csv|xlsx|xls)$/i)) {
      setParseError('يرجى رفع ملف بصيغة .csv أو .xlsx أو .xls')
      return
    }

    setParseError(null)
    setFileName(file.name)

    const isCsv = file.name.toLowerCase().endsWith('.csv')

    if (isCsv) {
      Papa.parse<Record<string, string>>(file, {
        header:         true,
        skipEmptyLines: true,
        transformHeader: (h: string) => h.trim(),
        complete(results) {
          if (!results.meta.fields?.length) {
            setParseError('الملف لا يحتوي على ترويسة (أعمدة).')
            return
          }
          processParsedData(results.meta.fields, results.data)
        },
        error(err) {
          setParseError(`Parse error: ${err.message}`)
        },
      })
    } else if (file.name.toLowerCase().endsWith('.xls')) {
      // Legacy binary Excel (97-2003) is not supported by the reader.
      setParseError('صيغة ‎.xls‎ القديمة غير مدعومة. افتح الملف في Excel واحفظه بصيغة ‎.xlsx‎ أو ‎.csv‎ ثم أعد رفعه.')
    } else {
      // Excel (.xlsx): parsed in the browser; the reader loads on demand.
      readFirstSheet(file)
        .then(({ headers, rows }) => {
          if (rows.length === 0) {
            setParseError('الملف فارغ أو لا يمكن قراءته.')
            return
          }
          if (headers.length === 0) {
            setParseError('الملف لا يحتوي على ترويسة (أعمدة).')
            return
          }
          processParsedData(headers, rows)
        })
        .catch((err: any) => {
          setParseError(`Excel parse error: ${err?.message || 'تعذّرت قراءة الملف.'}`)
        })
    }
  }

  function processParsedData(headers: string[], data: Record<string, any>[]) {
    setCsvHeaders(headers)
    setCsvRows(data)

    // Auto-detect mapping (CRM -> CSV Header)
    const autoMap: ColumnMapping = {}
    for (const opt of crmOptions) {
      const match = findBestMatchHeader(opt.value, opt.label, headers)
      autoMap[opt.value] = match || '__skip__'
    }
    setMapping(autoMap)
    setStep(2)
  }

  const onFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) handleFile(f)
  }

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFile(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ────────────────────────────────────────────────────────────────────────────
  //  STEP 4: Import
  // ────────────────────────────────────────────────────────────────────────────

  function handleImport() {
    startTransition(async () => {
      // Large files go up in ~1 MB chunks (Server Action bodies are capped at
      // 2 MB). All chunks share one batch id: one import in history / rollback.
      const chunks = chunkRowsBySize(validMappedRows)
      const total: ImportResult = { total: 0, invalidRows: 0, upserted: 0, duplicates: 0, errors: [] }
      let batchId: string | undefined
      setImportProgress({ done: 0, total: chunks.length })
      for (let i = 0; i < chunks.length; i++) {
        let res: ImportResult
        try {
          res = await bulkImportLeads(chunks[i], { batchId, isFinal: i === chunks.length - 1 })
        } catch (err: any) {
          total.errors.push(`الجزء ${i + 1} من ${chunks.length}: ${err?.message || 'تعذّر الإرسال'}`)
          break
        }
        total.total += res.total
        total.invalidRows += res.invalidRows
        total.upserted += res.upserted
        total.duplicates += res.duplicates
        total.errors.push(...res.errors)
        batchId = batchId ?? res.batchId
        setImportProgress({ done: i + 1, total: chunks.length })
        // Auth / permission failures repeat for every chunk: stop at the first.
        if (!res.batchId) break
      }
      total.batchId = batchId
      setImportProgress(null)
      setResult(total)
      setStep(4)
    })
  }

  function resetWizard() {
    setStep(1)
    setFileName('')
    setCsvHeaders([])
    setCsvRows([])
    setMapping({})
    setFallbacks({})
    setResult(null)
    setParseError(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  // ────────────────────────────────────────────────────────────────────────────
  //  Render
  // ────────────────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-canvas">

      {/* Top gold accent */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-5xl px-6 py-8">

        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="mb-8">
          <div className="mb-1 flex items-center gap-2 text-xs text-zinc-500">
            <Link prefetch={false} href="/leads" className="transition hover:text-primary-ink">العملاء المحتملون</Link>
            <span>/</span>
            <span className="text-zinc-700">استيراد ملف</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/30">
              <Upload size={20} className="text-primary-ink" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">استيراد العملاء</h1>
              <p className="text-xs text-zinc-500">
                استيراد العملاء — رفع ملف Excel / CSV مع ربط الحقول
              </p>
            </div>
          </div>
        </div>

        {/* ── Step bar ──────────────────────────────────────────────────── */}
        <div className="mb-8 rounded-2xl border border-line bg-surface px-6 py-4">
          <StepBar current={step} />
        </div>

        {/* ── Step panels ───────────────────────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-surface overflow-hidden">

          {/* ── STEP 1: Upload ──────────────────────────────────────────── */}
          {step === 1 && (
            <div className="p-8">
              <h2 className="mb-1 text-base font-bold text-ink">رفع ملف البيانات</h2>
              <p className="mb-6 text-sm text-muted">
                ندعم ملفات <code className="rounded bg-zinc-100 px-1 text-primary-ink">.xlsx</code> و <code className="rounded bg-zinc-100 px-1 text-primary-ink">.csv</code> (احفظ ملفات ‎.xls‎ القديمة بصيغة ‎.xlsx‎). يجب أن يحتوي الصف الأول على أسماء الأعمدة.
              </p>

              {parseError && (
                <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                  <AlertCircle size={15} className="shrink-0" />
                  {parseError}
                </div>
              )}

              {/* Drop zone */}
              <label
                htmlFor="csv-file-input"
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
                className={[
                  'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed',
                  'py-16 text-center transition-all duration-200',
                  isDragging
                    ? 'border-primary bg-primary-soft/60 shadow-sm'
                    : 'border-line hover:border-primary-border hover:bg-zinc-50',
                ].join(' ')}
              >
                <div className={[
                  'mb-4 flex h-16 w-16 items-center justify-center rounded-2xl transition-colors',
                  isDragging ? 'bg-primary/15' : 'bg-zinc-100',
                ].join(' ')}>
                  <Upload size={28} className={isDragging ? 'text-primary-ink' : 'text-zinc-500'} />
                </div>
                <p className="text-sm font-semibold text-ink">
                  {isDragging ? 'أفلت الملف هنا' : 'اسحب وأفلت ملف Excel أو CSV هنا'}
                </p>
                <p className="mt-1 text-xs text-zinc-500">أو انقر للاستعراض</p>
                <div className="mt-5 rounded-xl bg-primary-solid px-5 py-2 text-xs font-bold text-white">
                  تصفح الملفات
                </div>

                <input
                  ref={fileRef}
                  id="csv-file-input"
                  type="file"
                  accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                  className="sr-only"
                  onChange={onFileInput}
                />
              </label>

              {/* Tips */}
              <div className="mt-6 rounded-xl border border-line bg-zinc-50 px-5 py-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-primary-ink">
                  💡 نصائح لاستيراد ناجح
                </p>
                <ul className="space-y-1 text-xs text-muted">
                  <li>• تأكد من أن أسماء الأعمدة موجودة في الصف الأول.</li>
                  <li>• يمكن إدخال أرقام الهواتف بأي صيغة — سيتم توحيدها تلقائياً.</li>
                  <li>• يدعم النظام ربط الحقول تلقائياً بفضل الذكاء الاصطناعي.</li>
                  <li>• يوصى بحد أقصى 10,000 صف لكل عملية رفع.</li>
                </ul>
              </div>
            </div>
          )}

          {/* ── STEP 2: Column Mapper (Zoho Style) ───────────────────────── */}
          {step === 2 && (
            <div className="p-8">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-ink">ربط الحقول</h2>
                  <p className="mt-0.5 text-sm text-muted">
                    <FileText size={13} className="me-1 inline" />
                    <span className="text-primary-ink">{fileName}</span>
                    {' '}&mdash; {csvRows.length.toLocaleString('en-US')} صف، {csvHeaders.length} عمود في الملف.
                  </p>
                </div>
              </div>

              {/* Required field warning */}
              {(!hasPhone) && (
                <div className="mb-5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>
                    <strong>مطلوب:</strong> يرجى ربط{' '}
                    <span className="font-semibold text-amber-700">الهاتف الموحد</span>
                    {' '}قبل المتابعة. (إذا لم تقم بربط اسم العميل، سيتم استخدام قيمة افتراضية).
                  </span>
                </div>
              )}

              {/* Mapping table */}
              <div className="overflow-hidden rounded-xl border border-line">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line bg-canvas/50">
                      <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">
                        حقول النظام (CRM)
                      </th>
                      <th className="w-8 px-2 py-3 text-center text-zinc-500">←</th>
                      <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-primary-ink">
                        أعمدة الملف المرفوع
                      </th>
                      <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-zinc-500">
                        القيمة الاستبدالية <span className="font-normal">(اختياري)</span>
                      </th>
                      <th className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-widest text-zinc-500">
                        قيمة عينة من الملف
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {crmOptions.map((opt) => {
                      const selectedHeader = mapping[opt.value]
                      const isSkipped = !selectedHeader || selectedHeader === '__skip__'
                      const sample = isSkipped ? '' : (csvRows[0]?.[selectedHeader] ?? '')
                      
                      return (
                        <tr key={opt.value} className="hover:bg-zinc-50">
                          {/* CRM Field */}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-ink">{opt.label}</span>
                              {opt.required && (
                                <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                                  مطلوب
                                </span>
                              )}
                            </div>
                            {opt.group && (
                              <p className="text-[10px] text-zinc-500">{opt.group}</p>
                            )}
                          </td>

                          {/* Arrow */}
                          <td className="px-2 py-3 text-center">
                            <ArrowLeft
                              size={14}
                              className={isSkipped ? 'text-zinc-400' : 'text-primary-ink'}
                            />
                          </td>

                          {/* File Headers Dropdown */}
                          <td className="px-4 py-3">
                            <div className="relative">
                              <select
                                value={selectedHeader ?? '__skip__'}
                                onChange={(e) =>
                                  setMapping((prev) => ({
                                    ...prev,
                                    [opt.value]: e.target.value,
                                  }))
                                }
                                className={selectCls}
                              >
                                <option value="__skip__" className="bg-surface text-muted">— عدم استيراد هذا الحقل —</option>
                                {csvHeaders.map((h) => (
                                  <option key={h} value={h} className="bg-surface">
                                    {h}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown
                                size={13}
                                className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-zinc-500"
                              />
                            </div>
                          </td>

                          {/* Fallback Input */}
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              placeholder={opt.value === 'lead_name' ? 'مثال: بدون اسم' : 'اختياري...'}
                              value={fallbacks[opt.value] || ''}
                              onChange={(e) => setFallbacks(prev => ({ ...prev, [opt.value]: e.target.value }))}
                              className="w-full min-w-[120px] rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-zinc-400 focus:border-primary focus:outline-none transition"
                            />
                          </td>

                          {/* Sample value */}
                          <td className="px-4 py-3">
                            <span className="block max-w-[160px] truncate text-xs text-zinc-500">
                              {sample || fallbacks[opt.value] || <span className="text-zinc-400">—</span>}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Navigation */}
              <div className="mt-6 flex items-center justify-between">
                <button
                  onClick={() => { setStep(1); setFileName('') }}
                  className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm text-muted transition hover:bg-zinc-50 hover:text-ink"
                >
                  <ArrowRight size={15} /> رجوع
                </button>
                <button
                  onClick={() => setStep(3)}
                  disabled={!canPreview}
                  className="flex items-center gap-2 rounded-xl bg-primary-solid px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  معاينة البيانات <ArrowLeft size={15} />
                </button>
              </div>
            </div>
          )}

          {/* ── STEP 3: Preview ──────────────────────────────────────────── */}
          {step === 3 && (
            <div className="p-8">
              <h2 className="mb-1 text-base font-bold text-ink">معاينة الاستيراد</h2>
              <p className="mb-5 text-sm text-muted">
                راجع بيانات العملاء وحالة كل صف قبل التأكيد. تم توحيد أرقام الهواتف.
              </p>

              {/* Summary cards */}
              <div className="mb-6 grid grid-cols-3 gap-4">
                {[
                  {
                    label: 'صفوف صالحة',
                    value: validMappedRows.length.toLocaleString('en-US'),
                    icon:  <CheckCircle2 size={16} className="text-emerald-700" />,
                    color: 'from-emerald-500/10',
                  },
                  {
                    label: 'تم التخطي (الهاتف مفقود)',
                    value: invalidMappedRows.toLocaleString('en-US'),
                    icon:  <X size={16} className="text-red-700" />,
                    color: 'from-red-500/10',
                  },
                  {
                    label: 'الحقول المربوطة',
                    value: Object.values(mapping).filter((v) => v !== '__skip__').length.toString(),
                    icon:  <Zap size={16} className="text-primary-ink" />,
                    color: 'from-primary/10',
                  },
                ].map((s) => (
                  <div
                    key={s.label}
                    className={`rounded-xl border border-line bg-gradient-to-br ${s.color} to-transparent p-4`}
                  >
                    <div className="mb-1 flex items-center gap-2">
                      {s.icon}
                      <span className="text-xs text-muted">{s.label}</span>
                    </div>
                    <p className="text-2xl font-bold text-ink">{s.value}</p>
                  </div>
                ))}
              </div>

              {/* Preview table — first 10 rows */}
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line bg-canvas/50">
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        #
                      </th>
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        الاسم
                      </th>
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        الهاتف (موحد)
                      </th>
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        الحالة
                      </th>
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        المصدر
                      </th>
                      <th className="px-4 py-3 text-start font-bold uppercase tracking-widest text-primary-ink">
                        حالة الصف (سبب الاستبعاد إن وجد)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {mappedRows.slice(previewPage * 50, (previewPage + 1) * 50).map((row, idx) => {
                      const absoluteIdx = previewPage * 50 + idx + 1
                      const isValid = !!(row.unified_phone)
                      const reason = isValid ? 'صالح للاستيراد' : 'مستبعد: رقم الهاتف مفقود'

                      return (
                        <tr
                          key={absoluteIdx}
                          className={isValid ? 'hover:bg-zinc-50' : 'bg-red-500/5'}
                        >
                          <td className="px-4 py-2.5 text-zinc-500">{absoluteIdx}</td>
                          <td className="px-4 py-2.5 font-medium text-ink">
                            {row.lead_name || <span className="text-zinc-500 italic">بدون اسم</span>}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-teal-700">
                            {row.unified_phone || <span className="text-red-700">—</span>}
                          </td>
                          <td className="px-4 py-2.5 text-muted">
                            {row.lead_status || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-muted">
                            {row.lead_source || '—'}
                          </td>
                          <td className="px-4 py-2.5">
                            {isValid
                              ? <Check size={13} className="text-emerald-700" />
                              : <X    size={13} className="text-red-700" />
                            }
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {mappedRows.length > 10 && (
                <p className="mt-2 text-center text-xs text-zinc-500">
                  عرض 10 من {mappedRows.length} صف
                </p>
              )}

              {/* Navigation */}
              <div className="mt-6 flex items-center justify-between">
                <button
                  onClick={() => setStep(2)}
                  disabled={isPending}
                  className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm text-muted transition hover:bg-zinc-50 hover:text-ink disabled:pointer-events-none"
                >
                  <ArrowRight size={15} /> رجوع
                </button>

                <button
                  onClick={handleImport}
                  disabled={isPending || validMappedRows.length === 0}
                  id="start-import-btn"
                  className="flex min-w-[200px] items-center justify-center gap-2 rounded-xl bg-primary-solid px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isPending ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      {importProgress && importProgress.total > 1
                        ? `جاري الاستيراد... ${importProgress.done}/${importProgress.total}`
                        : 'جاري الاستيراد...'}
                    </>
                  ) : (
                    <>
                      <TrendingUp size={15} />
                      استيراد {validMappedRows.length.toLocaleString('en-US')} عميل
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ── STEP 4: Result ───────────────────────────────────────────── */}
          {step === 4 && importResult && (
            <div className="flex flex-col items-center px-8 py-14 text-center">

              {importResult.upserted > 0 ? (
                <>
                  <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-500/15 ring-2 ring-emerald-500/30">
                    <CheckCircle2 size={40} className="text-emerald-700" />
                  </div>
                  <h2 className="text-2xl font-bold text-ink">تم الاستيراد بنجاح!</h2>
                  <p className="mt-2 text-sm text-muted">
                    تم استيراد عملائك إلى النظام بنجاح.
                  </p>
                </>
              ) : (
                <>
                  <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-500/15 ring-2 ring-amber-500/30">
                    <AlertTriangle size={40} className="text-amber-700" />
                  </div>
                  <h2 className="text-2xl font-bold text-ink">اكتمل الاستيراد</h2>
                  <p className="mt-2 text-sm text-muted">
                    {importResult.duplicates > 0
                      ? 'جميع الصفوف كانت مكررة — لم تتم إضافة أي عملاء جدد.'
                      : 'لم يتم العثور على صفوف صالحة.'}
                  </p>
                </>
              )}

              {/* Result stats */}
              <div className="mt-8 grid w-full max-w-md grid-cols-2 gap-4">
                {[
                  { label: 'تم الاستيراد',         value: importResult.upserted,    color: 'text-emerald-700' },
                  { label: 'مكرر (تم تخطيه)',value: importResult.duplicates,  color: 'text-amber-700' },
                  { label: 'صفوف غير صالحة',       value: importResult.invalidRows, color: 'text-red-700' },
                  { label: 'إجمالي المعالجة',    value: importResult.total,       color: 'text-primary-ink' },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl border border-line bg-zinc-100 px-4 py-4"
                  >
                    <p className={`text-3xl font-bold ${s.color}`}>{s.value.toLocaleString('en-US')}</p>
                    <p className="mt-1 text-xs text-zinc-500">{s.label}</p>
                  </div>
                ))}
              </div>

              {/* DB errors, if any */}
              {importResult.errors.length > 0 && (
                <div className="mt-6 w-full max-w-md rounded-xl border border-red-500/20 bg-red-500/5 px-5 py-4 text-start">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-red-700">
                    <AlertCircle size={13} /> أخطاء
                  </p>
                  <ul className="space-y-1">
                    {importResult.errors.map((e, i) => (
                      <li key={i} className="text-xs text-muted">{e}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Actions */}
              <div className="mt-8 flex items-center gap-4">
                <button
                  onClick={resetWizard}
                  className="flex items-center gap-2 rounded-xl border border-line px-5 py-2.5 text-sm text-zinc-700 transition hover:border-zinc-300 hover:text-ink"
                >
                  <RefreshCw size={14} /> استيراد ملف آخر
                </button>
                <Link prefetch={false}
                  href="/leads"
                  className="flex items-center gap-2 rounded-xl bg-primary-solid px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-primary-solid-hover"
                >
                  <Users size={15} /> عرض العملاء
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
