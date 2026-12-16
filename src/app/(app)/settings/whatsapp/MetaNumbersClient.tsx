'use client'

import { useState, useTransition } from 'react'
import {
  AlertTriangle, CheckCircle2, ChevronDown, Clock, Copy, KeyRound, Link2, Loader2,
  MessageSquare, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, X,
} from 'lucide-react'
import {
  activateWhatsAppNumber, regenerateVerifyToken, removeWhatsAppNumber, saveWhatsAppNumber,
  listWhatsAppNumbers,
} from '@/app/actions/whatsappNumbers'
import type { WhatsAppNumberView, WorkspaceMember } from '@/lib/whatsapp/numbers'

type Props = { initialNumbers: WhatsAppNumberView[]; members: WorkspaceMember[]; keyConfigured: boolean; maxNumbers: number }

type FormState = {
  id?: string
  display_name: string
  phone_number_id: string
  waba_id: string
  access_token: string
  app_secret: string
  auto_create_lead: boolean
  default_owner_id: string
}

const EMPTY_FORM: FormState = {
  display_name: '', phone_number_id: '', waba_id: '', access_token: '', app_secret: '', auto_create_lead: false, default_owner_id: '',
}

const QUALITY: Record<string, { label: string; cls: string }> = {
  GREEN: { label: 'جودة عالية', cls: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20' },
  YELLOW: { label: 'جودة متوسطة', cls: 'bg-amber-500/10 text-amber-800 ring-amber-500/20' },
  RED: { label: 'جودة منخفضة', cls: 'bg-red-500/10 text-red-700 ring-red-500/20' },
}

function Badge({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${cls}`}>{children}</span>
}

function StatusBadge({ n }: { n: WhatsAppNumberView }) {
  return n.status === 'active'
    ? <Badge cls="bg-emerald-500/10 text-emerald-700 ring-emerald-500/20"><CheckCircle2 size={13} />متصل وجاهز</Badge>
    : <Badge cls="bg-amber-500/10 text-amber-800 ring-amber-500/20"><Clock size={13} />بانتظار الاختبار والتفعيل</Badge>
}

function WebhookBadge({ n }: { n: WhatsAppNumberView }) {
  if (n.webhook_verified_at) return <Badge cls="bg-emerald-500/10 text-emerald-700 ring-emerald-500/20"><Link2 size={13} />الـ Webhook متصل</Badge>
  if (n.webhook_subscribed) return <Badge cls="bg-amber-500/10 text-amber-800 ring-amber-500/20"><Clock size={13} />الـ Webhook بانتظار تأكيد ميتا</Badge>
  return <Badge cls="bg-zinc-500/10 text-muted ring-zinc-500/20"><Link2 size={13} />الـ Webhook غير مربوط</Badge>
}

function CopyField({ label, value, secret }: { label: string; value: string | null; secret?: boolean }) {
  const [copied, setCopied] = useState(false)
  const [shown, setShown] = useState(!secret)
  const copy = async () => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      const t = document.createElement('textarea')
      t.value = value
      document.body.appendChild(t)
      t.select()
      document.execCommand('copy')
      t.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-muted">{label}</div>
      <div className="flex items-center gap-2">
        <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink">
          {value ? (shown ? value : '•'.repeat(24)) : 'غير متاح'}
        </code>
        {secret && value && (
          <button type="button" onClick={() => setShown((s) => !s)} className="rounded-lg border border-line px-2.5 py-2 text-xs text-ink hover:bg-canvas">
            {shown ? 'إخفاء' : 'إظهار'}
          </button>
        )}
        <button
          type="button" onClick={copy} disabled={!value} aria-label={`نسخ ${label}`}
          className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-2 text-xs text-ink hover:bg-canvas disabled:opacity-40"
        >
          <Copy size={13} />{copied ? 'تم النسخ' : 'نسخ'}
        </button>
      </div>
    </div>
  )
}

function Requirements({ open }: { open: boolean }) {
  return (
    <details open={open} className="group mb-6 rounded-2xl border border-line bg-surface p-5">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold text-ink">
        <span className="flex items-center gap-2"><ShieldCheck size={17} className="text-emerald-700" />الشروط والمتطلبات قبل ربط رقم</span>
        <ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
      </summary>
      <ol className="mt-4 list-decimal space-y-2 pr-5 text-sm leading-7 text-ink">
        <li>حساب <b>Meta Business</b> (Business Portfolio) وتطبيق على <b>Meta for Developers</b> مضاف إليه منتج <b>WhatsApp</b>.</li>
        <li>رقم هاتف <b>غير مسجّل حاليًا</b> على تطبيق واتساب أو واتساب للأعمال على الموبايل (أو احذفه من التطبيق أولًا)، ومضاف داخل حساب واتساب للأعمال (WABA).</li>
        <li>
          <b>Permanent Token لمستخدم نظام (System User)</b> من Business Settings ← Users ← System Users، بصلاحيتي
          {' '}<code dir="ltr">whatsapp_business_management</code> و <code dir="ltr">whatsapp_business_messaging</code>، مع إسناد التطبيق وحساب WABA له.
          {' '}<span className="font-semibold text-red-700">لا تستخدم الـ Token المؤقت من صفحة API Setup، فهو ينتهي خلال 24 ساعة وتتوقف الخدمة.</span>
        </li>
        <li><b>App Secret</b> من إعدادات التطبيق: App settings ← Basic. نستخدمه للتحقق من أن كل رسالة واردة مرسلة فعلًا من ميتا.</li>
        <li>
          <b>وسيلة دفع</b> مضافة في WhatsApp Manager باسم شركتك. رسوم ميتا على الرسائل تُحتسب <b>حسب تسعير ميتا الحالي</b> وتُخصم من بطاقتك مباشرة، ولا يحصّل مدار أي رسوم على الرسائل.
        </li>
        <li>قبل توثيق نشاطك التجاري لدى ميتا تكون حدود الإرسال أقل، ويُنصح بالتوثيق من Business Settings ← Security Center.</li>
      </ol>
      <p className="mt-4 rounded-xl bg-canvas p-3 text-xs leading-6 text-muted">
        بعد الحفظ سيظهر لكل رقم <b>رابط Webhook</b> و <b>Verify Token</b> خاصان به. زر «اختبار وتفعيل» يحاول ربطهما تلقائيًا؛
        وإن لم تقبل ميتا ذلك، الصقهما في تطبيقك: WhatsApp ← Configuration ← Webhook، ثم اشترك في حقل <code dir="ltr">messages</code>.
      </p>
    </details>
  )
}

function Field(props: {
  label: string; name: keyof FormState; value: string; onChange: (v: string) => void
  error?: string; placeholder?: string; type?: string; hint?: string; ltr?: boolean; secret?: boolean
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-ink">{props.label}</span>
      <input
        name={props.name} type={props.type ?? 'text'} value={props.value} placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)} spellCheck={false}
        dir={props.ltr ? 'ltr' : undefined}
        // Secrets: never let the browser / password managers fill the Madar login password here.
        autoComplete={props.secret ? 'new-password' : 'off'}
        {...(props.secret ? { 'data-1p-ignore': 'true', 'data-lpignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' } : {})}
        className={`w-full rounded-xl border bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-emerald-500/30 ${props.error ? 'border-red-400' : 'border-line'}`}
      />
      {props.hint && !props.error && <span className="mt-1 block text-xs text-muted">{props.hint}</span>}
      {props.error && <span className="mt-1 block text-xs font-semibold text-red-700">{props.error}</span>}
    </label>
  )
}

function NumberForm({ initial, editing, members, onCancel, onSaved }: {
  initial: FormState; editing: WhatsAppNumberView | null; members: WorkspaceMember[]
  onCancel: () => void; onSaved: (id: string) => void
}) {
  const [f, setF] = useState<FormState>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof FormState) => (v: string) => setF((s) => ({ ...s, [k]: v }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    setFormError(null)
    start(async () => {
      const r = await saveWhatsAppNumber(f)
      if (r.success) onSaved(r.data.id)
      else {
        setFormError(r.error)
        setErrors(r.fieldErrors ?? {})
      }
    })
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-line bg-surface p-5" aria-label="بيانات رقم واتساب">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-bold text-ink">{editing ? `تعديل: ${editing.display_name}` : 'إضافة رقم واتساب'}</h2>
        <button type="button" onClick={onCancel} aria-label="إغلاق" className="rounded-lg p-1.5 text-muted hover:bg-canvas"><X size={18} /></button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اسم الرقم داخل مدار" name="display_name" value={f.display_name} onChange={set('display_name')} error={errors.display_name} placeholder="مثال: المبيعات - الرياض" />
        <div className="hidden sm:block" />
        <Field label="Phone Number ID" name="phone_number_id" value={f.phone_number_id} onChange={set('phone_number_id')} error={errors.phone_number_id} ltr hint="من WhatsApp ← API Setup في تطبيقك" />
        <Field label="WhatsApp Business Account ID (WABA ID)" name="waba_id" value={f.waba_id} onChange={set('waba_id')} error={errors.waba_id} ltr />
        <Field
          label="Permanent Access Token" name="access_token" type="password" secret value={f.access_token} onChange={set('access_token')} error={errors.access_token} ltr
          placeholder={editing?.access_token_hint ? `محفوظ (${editing.access_token_hint})` : 'EAA...'}
          hint={editing ? 'اتركه فارغًا للإبقاء على الـ Token الحالي.' : 'Token مستخدم النظام الدائم، وليس المؤقت.'}
        />
        <Field
          label="App Secret" name="app_secret" type="password" secret value={f.app_secret} onChange={set('app_secret')} error={errors.app_secret} ltr
          placeholder={editing?.app_secret_hint ? `محفوظ (${editing.app_secret_hint})` : ''}
          hint={editing ? 'اتركه فارغًا للإبقاء على القيمة الحالية.' : 'App settings ← Basic ← App Secret'}
        />
      </div>

      <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
        <input
          type="checkbox" role="switch" name="auto_create_lead" checked={f.auto_create_lead}
          onChange={(e) => setF((s) => ({ ...s, auto_create_lead: e.target.checked }))}
          className="mt-1 h-4 w-4 accent-emerald-600"
        />
        <span>
          <span className="block text-sm font-semibold text-ink">إنشاء عميل تلقائيًا للأرقام الجديدة</span>
          <span className="block text-xs leading-6 text-muted">
            مقفول افتراضيًا: الرسالة من رقم غير مسجّل تظهر كمحادثة غير مربوطة ويمكن تحويلها لعميل بضغطة.
            فعّله إذا كنت تستخدم إعلانات Click-to-WhatsApp وتريد إضافة كل رقم جديد كعميل.
          </span>
        </span>
      </label>

      {f.auto_create_lead && (
        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-semibold text-ink">مالك العملاء الجدد</span>
          <select
            name="default_owner_id" value={f.default_owner_id} onChange={(e) => setF((s) => ({ ...s, default_owner_id: e.target.value }))}
            className={`w-full rounded-xl border bg-surface px-3 py-2.5 text-sm text-ink ${errors.default_owner_id ? 'border-red-400' : 'border-line'}`}
          >
            <option value="">تلقائي (مسؤول واتساب الذي ربط الرقم)</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          </select>
          {errors.default_owner_id && <span className="mt-1 block text-xs font-semibold text-red-700">{errors.default_owner_id}</span>}
        </label>
      )}

      {formError && <p role="alert" className="mt-4 rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-700">{formError}</p>}

      <div className="mt-5 flex justify-end gap-3">
        <button type="button" onClick={onCancel} className="rounded-xl border border-line px-4 py-2.5 text-sm text-ink hover:bg-canvas">إلغاء</button>
        <button type="submit" disabled={pending} className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white hover:bg-primary-solid-hover disabled:opacity-60">
          {pending && <Loader2 size={15} className="animate-spin" />}حفظ
        </button>
      </div>
    </form>
  )
}

function NumberCard({ n, onEdit, onChanged }: {
  n: WhatsAppNumberView; onEdit: () => void; onChanged: (list?: WhatsAppNumberView[]) => void
}) {
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<'activate' | 'token' | 'remove' | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'warn' | 'error'; text: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const quality = n.quality_rating ? QUALITY[n.quality_rating.toUpperCase()] : null

  const run = (kind: 'activate' | 'token' | 'remove', fn: () => Promise<void>) => {
    setBusy(kind)
    setMessage(null)
    start(async () => {
      try { await fn() } finally { setBusy(null) }
    })
  }

  const activate = () => run('activate', async () => {
    const r = await activateWhatsAppNumber(n.id)
    if (!r.success) {
      setMessage({ kind: 'error', text: r.error })
      onChanged()
      return
    }
    const notes = [r.data.webhookNote].filter(Boolean)
    setMessage(notes.length
      ? { kind: 'warn', text: `تم التفعيل. ${notes.join(' ')}` }
      : { kind: 'ok', text: 'تم التحقق من البيانات وتفعيل الرقم وربط الـ Webhook.' })
    onChanged()
  })

  const newToken = () => run('token', async () => {
    const r = await regenerateVerifyToken(n.id)
    setMessage(r.success
      ? { kind: 'warn', text: 'تم إنشاء Verify Token جديد. اضغط «اختبار وتفعيل» أو حدّثه في إعدادات الـ Webhook بتطبيقك.' }
      : { kind: 'error', text: r.error })
    onChanged()
  })

  const remove = () => run('remove', async () => {
    const r = await removeWhatsAppNumber(n.id)
    if (r.success) onChanged()
    else setMessage({ kind: 'error', text: r.error })
  })

  const msgCls = message?.kind === 'ok' ? 'bg-emerald-500/10 text-emerald-800'
    : message?.kind === 'warn' ? 'bg-amber-500/10 text-amber-900' : 'bg-red-500/10 text-red-700'

  return (
    <article className="rounded-2xl border border-line bg-surface p-5" aria-label={`رقم ${n.display_name}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-ink">{n.display_name}</h3>
          <p dir="ltr" className="mt-0.5 text-right text-sm text-muted">{n.phone_number ?? 'يظهر الرقم بعد التفعيل'}</p>
          {n.verified_name && <p className="mt-0.5 text-xs text-muted">الاسم المعتمد لدى ميتا: {n.verified_name}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge n={n} />
          <WebhookBadge n={n} />
          {quality && <Badge cls={quality.cls}>{quality.label}</Badge>}
          {n.auto_create_lead && <Badge cls="bg-sky-500/10 text-sky-800 ring-sky-500/20">إنشاء عميل تلقائي</Badge>}
        </div>
      </div>

      {n.last_error && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-500/10 p-3 text-sm text-red-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />{n.last_error}
        </p>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <CopyField label="Webhook URL (Callback URL)" value={n.callback_url} />
        <CopyField label="Verify Token" value={n.verify_token} secret />
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-1 text-xs text-muted sm:grid-cols-4">
        <div><dt className="inline">Phone Number ID: </dt><dd dir="ltr" className="inline text-ink">{n.meta_phone_number_id ?? '-'}</dd></div>
        <div><dt className="inline">WABA ID: </dt><dd dir="ltr" className="inline text-ink">{n.waba_id ?? '-'}</dd></div>
        <div><dt className="inline">Token: </dt><dd dir="ltr" className="inline text-ink">{n.access_token_hint ?? '-'}</dd></div>
        <div><dt className="inline">App Secret: </dt><dd dir="ltr" className="inline text-ink">{n.app_secret_hint ?? '-'}</dd></div>
      </dl>

      {message && <p role="status" className={`mt-4 rounded-xl p-3 text-sm font-semibold ${msgCls}`}>{message.text}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button" onClick={activate} disabled={pending}
          className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-4 py-2 text-sm font-bold text-white hover:bg-primary-solid-hover disabled:opacity-60"
        >
          {busy === 'activate' ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}اختبار وتفعيل
        </button>
        <button type="button" onClick={onEdit} disabled={pending} className="inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2 text-sm text-ink hover:bg-canvas disabled:opacity-60">
          <Pencil size={14} />تعديل
        </button>
        <button type="button" onClick={newToken} disabled={pending} className="inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2 text-sm text-ink hover:bg-canvas disabled:opacity-60">
          {busy === 'token' ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}Verify Token جديد
        </button>
        {confirmRemove ? (
          <span className="inline-flex items-center gap-2 rounded-xl bg-red-500/10 px-3 py-1.5 text-sm text-red-700">
            حذف الرقم وبيانات الربط؟
            <button type="button" onClick={remove} disabled={pending} className="rounded-lg bg-red-600 px-3 py-1 text-xs font-bold text-white disabled:opacity-60">
              {busy === 'remove' ? <Loader2 size={13} className="animate-spin" /> : 'تأكيد الحذف'}
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)} className="text-xs underline">إلغاء</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmRemove(true)} disabled={pending} className="inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2 text-sm text-red-700 hover:bg-red-500/5 disabled:opacity-60">
            <Trash2 size={14} />حذف
          </button>
        )}
      </div>
    </article>
  )
}

export default function MetaNumbersClient({ initialNumbers, members, keyConfigured, maxNumbers }: Props) {
  const [numbers, setNumbers] = useState(initialNumbers)
  const [form, setForm] = useState<{ initial: FormState; editing: WhatsAppNumberView | null } | null>(null)
  const [refreshing, start] = useTransition()

  const refresh = () => start(async () => {
    const r = await listWhatsAppNumbers()
    if (r.success) setNumbers(r.data)
  })

  const atLimit = numbers.length >= maxNumbers
  const canAdd = keyConfigured && !atLimit
  const openNew = () => setForm({ initial: EMPTY_FORM, editing: null })
  const openEdit = (n: WhatsAppNumberView) => setForm({
    editing: n,
    initial: {
      id: n.id, display_name: n.display_name, phone_number_id: n.meta_phone_number_id ?? '', waba_id: n.waba_id ?? '',
      access_token: '', app_secret: '', auto_create_lead: n.auto_create_lead, default_owner_id: n.default_owner_id ?? '',
    },
  })

  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/30">
              <MessageSquare size={22} className="text-emerald-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">أرقام واتساب</h1>
              <p className="text-sm text-muted">ربط أرقام WhatsApp Business الرسمية (Cloud API) بحساب ميتا الخاص بشركتك</p>
              <p data-testid="numbers-usage" className={`mt-1 text-xs font-semibold ${atLimit ? 'text-amber-800' : 'text-emerald-800'}`}>
                باقة واتساب: {numbers.length} من {maxNumbers} {maxNumbers === 1 ? 'رقم' : 'أرقام'}
                {atLimit && ' · وصلت للحد الأقصى، تواصل معنا لزيادة عدد الأرقام'}
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink hover:bg-canvas disabled:opacity-50">
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />تحديث
            </button>
            <button type="button" onClick={openNew} disabled={!canAdd} className="inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white hover:bg-primary-solid-hover disabled:opacity-50">
              <Plus size={18} />إضافة رقم
            </button>
          </div>
        </header>

        {!keyConfigured && (
          <p role="alert" className="mb-6 flex items-start gap-2 rounded-2xl bg-red-500/10 p-4 text-sm font-semibold text-red-700">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            ربط أرقام واتساب غير متاح حاليًا: مفتاح تشفير البيانات غير مضبوط على الخادم. تواصل مع الدعم الفني.
          </p>
        )}

        <Requirements open={numbers.length === 0} />

        {form && (
          <NumberForm
            key={form.editing?.id ?? 'new'}
            initial={form.initial}
            editing={form.editing}
            members={members}
            onCancel={() => setForm(null)}
            onSaved={() => { setForm(null); refresh() }}
          />
        )}

        {numbers.length === 0 ? (
          !form && (
            <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center">
              <p className="text-sm text-muted">لا توجد أرقام مربوطة بعد.</p>
              <button type="button" onClick={openNew} disabled={!canAdd} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white hover:bg-primary-solid-hover disabled:opacity-50">
                <Plus size={16} />إضافة أول رقم
              </button>
            </div>
          )
        ) : (
          <div className="space-y-4">
            {numbers.map((n) => (
              <NumberCard key={n.id} n={n} onEdit={() => openEdit(n)} onChanged={refresh} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
