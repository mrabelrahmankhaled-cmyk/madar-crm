'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import LegalLinks from '@/components/legal/LegalLinks'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  Building2, User, Mail, Phone, Lock, Eye, EyeOff, Loader2, AlertCircle, MailCheck,
} from 'lucide-react'
import { signUp, resendConfirmation } from '@/app/actions/auth'
import { signupSchema, type SignupInput } from '@/lib/validations/signup.schema'
import { BRAND_NAME } from '@/lib/config/brand'
import Logo from '@/components/brand/Logo'

const inputCls =
  'w-full rounded-xl border border-line bg-zinc-100 ' +
  'py-3 pr-11 pl-4 text-sm text-ink placeholder:text-zinc-500 ' +
  'outline-none transition-all duration-150 ' +
  'focus:border-primary focus:ring-2 focus:ring-primary/20 ' +
  'disabled:opacity-50 disabled:cursor-not-allowed'
const iconCls = 'pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-500'
const errorCls = 'mt-1.5 flex items-center gap-1.5 text-xs text-red-700'

type FieldName = keyof SignupInput

export default function SignupPage() {
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignupInput>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(signupSchema) as any,
    mode: 'onTouched',
  })

  const isBusy = isPending || isSubmitting

  function onSubmit(data: SignupInput) {
    setServerError(null)
    startTransition(async () => {
      // Redirects into the app when no email confirmation is required.
      const res = await signUp(data)
      if (res.success) {
        setSentTo(res.email)
        return
      }
      setServerError(res.error)
      for (const [field, message] of Object.entries(res.fieldErrors ?? {})) {
        if (message) setError(field as FieldName, { type: 'server', message })
      }
    })
  }

  if (sentTo) return <CheckInbox email={sentTo} />

  const field = (
    name: FieldName,
    label: string,
    icon: React.ReactNode,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium text-zinc-700">{label}</label>
      <div className="relative">
        <span className={iconCls}>{icon}</span>
        <input id={name} className={inputCls} disabled={isBusy} aria-invalid={!!errors[name]} {...props} {...register(name)} />
      </div>
      {errors[name] && (
        <p className={errorCls} role="alert">
          <AlertCircle size={12} /> {errors[name]?.message as string}
        </p>
      )}
    </div>
  )

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10" dir="rtl">
      <div className="relative z-10 w-full max-w-lg animate-slide-up">
        <div className="overflow-hidden rounded-3xl border border-primary-border bg-surface shadow-2xl shadow-zinc-900/10">
          <div className="h-[2px] w-full bg-primary" />
          <div className="px-8 py-9">
            <div className="mb-7 flex flex-col items-center gap-3 text-center">
              <Logo size="lg" />
              <h1 className="text-xl font-extrabold text-ink">سجّل شركتك في {BRAND_NAME}</h1>
              <p className="text-sm text-muted">تجربة مجانية لمدة 14 يوماً، دون الحاجة إلى بطاقة ائتمان.</p>
            </div>

            {serverError && (
              <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-700" role="alert">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              {field('companyName', 'اسم الشركة', <Building2 size={16} />, { autoComplete: 'organization', placeholder: 'مثال: شركة النور للتسويق العقاري' })}
              {field('fullName', 'اسم المسؤول', <User size={16} />, { autoComplete: 'name', placeholder: 'الاسم بالكامل' })}
              <div className="grid gap-4 sm:grid-cols-2">
                {field('email', 'البريد الإلكتروني', <Mail size={16} />, { type: 'email', dir: 'ltr', autoComplete: 'email', placeholder: 'you@company.com' })}
                {field('phone', 'رقم الجوال', <Phone size={16} />, { type: 'tel', dir: 'ltr', autoComplete: 'tel', placeholder: '+201001234567' })}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-zinc-700">كلمة المرور</label>
                  <div className="relative">
                    <span className={iconCls}><Lock size={16} /></span>
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete="new-password"
                      className={inputCls + ' pl-10'}
                      disabled={isBusy}
                      aria-invalid={!!errors.password}
                      {...register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-700"
                      aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className={errorCls} role="alert"><AlertCircle size={12} /> {errors.password.message}</p>
                  )}
                </div>
                {field('confirmPassword', 'تأكيد كلمة المرور', <Lock size={16} />, {
                  type: showPassword ? 'text' : 'password', dir: 'ltr', autoComplete: 'new-password',
                })}
              </div>
              <p className="text-xs text-zinc-500">8 أحرف على الأقل، تحتوي على حروف وأرقام.</p>

              <button
                type="submit"
                disabled={isBusy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-solid py-3 text-sm font-bold text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
              >
                {isBusy && <Loader2 size={16} className="animate-spin" />}
                إنشاء حساب الشركة
              </button>
              <p className="text-center text-xs text-zinc-500">
                بإنشاء الحساب فإنك توافق على{' '}
                <Link href="/terms" className="text-primary-ink hover:underline">شروط الاستخدام</Link> و{' '}
                <Link href="/privacy" className="text-primary-ink hover:underline">سياسة الخصوصية</Link>.
              </p>
            </form>

            <p className="mt-6 text-center text-sm text-muted">
              لديك حساب بالفعل؟{' '}
              <Link href="/login" className="font-semibold text-primary-ink hover:text-primary-ink">
                تسجيل الدخول
              </Link>
            </p>
          </div>
        </div>
        <LegalLinks className="mt-4" />
      </div>
    </main>
  )
}

function CheckInbox({ email }: { email: string }) {
  const [status, setStatus] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4" dir="rtl">
      <div className="w-full max-w-md rounded-3xl border border-primary-border bg-surface p-8 text-center shadow-2xl">
        <MailCheck size={44} className="mx-auto mb-4 text-emerald-700" />
        <h1 className="mb-2 text-xl font-extrabold text-ink">أكّد بريدك الإلكتروني</h1>
        <p className="mb-1 text-sm text-zinc-700">أرسلنا رسالة تأكيد إلى:</p>
        <p className="mb-4 font-mono text-sm text-primary-ink" dir="ltr">{email}</p>
        <p className="mb-6 text-sm text-muted">
          اضغط على الرابط الموجود في الرسالة للدخول إلى حساب شركتك مباشرة. إن لم تجدها، تحقّق من مجلد الرسائل غير المرغوب فيها.
        </p>
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const res = await resendConfirmation(email)
              setStatus(res.success ? 'تم إرسال رسالة جديدة.' : res.error ?? 'تعذّر الإرسال.')
            })
          }
          className="mb-3 inline-flex items-center gap-2 rounded-xl border border-line px-5 py-2 text-sm text-ink hover:border-primary/50 disabled:opacity-60"
        >
          {isPending && <Loader2 size={14} className="animate-spin" />}
          إعادة إرسال رسالة التأكيد
        </button>
        {status && <p className="mb-3 text-xs text-muted">{status}</p>}
        <p className="text-sm">
          <Link href="/login" className="text-primary-ink hover:text-primary-ink">الانتقال إلى تسجيل الدخول</Link>
        </p>
      </div>
    </main>
  )
}
