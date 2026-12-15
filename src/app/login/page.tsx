'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import LegalLinks from '@/components/legal/LegalLinks'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Mail, Lock, Loader2, AlertCircle, Eye, EyeOff } from 'lucide-react'
import { logIn } from '@/app/actions/auth'
import { BRAND_NAME } from '@/lib/config/brand'
import Logo from '@/components/brand/Logo'

// ── Local schema (mirrors server-side; keeps the client bundle small) ─────────
const loginSchema = z.object({
  email:    z.string().email('أدخل بريداً إلكترونياً صحيحاً').trim(),
  password: z.string().min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'),
})
type LoginInput = z.infer<typeof loginSchema>

// ── Shared input wrapper class ─────────────────────────────────────────────────
const fieldWrap = 'relative'
const inputCls  =
  'w-full rounded-xl border border-line bg-zinc-100 ' +
  'py-3 pl-11 pr-4 text-sm text-ink placeholder:text-zinc-500 ' +
  'outline-none transition-all duration-150 ' +
  'focus:border-primary focus:ring-2 focus:ring-primary/20 ' +
  'disabled:opacity-50 disabled:cursor-not-allowed'
const iconCls = 'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500'
const errorCls = 'mt-1.5 flex items-center gap-1.5 text-xs text-red-700'

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError]   = useState<string | null>(null)

  // Messages from /auth/callback (read on the client to keep this page static).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('error') === 'confirm_failed') {
      setServerError('رابط التأكيد غير صالح أو انتهت صلاحيته. سجّل الدخول، أو اطلب رسالة جديدة من صفحة التسجيل.')
    }
  }, [])
  const [isPending, startTransition]    = useTransition()

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(loginSchema) as any,
  })

  const isBusy = isPending || isSubmitting

  function onSubmit(data: LoginInput) {
    setServerError(null)
    startTransition(async () => {
      // logIn redirects on success — only returns on error
      const result = await logIn(data)
      if (!result.success) setServerError(result.error)
    })
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4">

      {/* Subtle radial glow behind card */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-1/3 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-soft/60 blur-3xl" />
        <div className="absolute left-1/4 bottom-1/4 h-[300px] w-[300px] rounded-full bg-blue-500/5 blur-3xl" />
      </div>

      {/* ── Login Card ──────────────────────────────────────────────────── */}
      <div className="relative z-10 w-full max-w-md animate-slide-up">
        <div className="overflow-hidden rounded-3xl border border-primary-border bg-surface shadow-2xl shadow-zinc-900/10">

          {/* Brand accent line */}
          <div className="h-[2px] w-full bg-primary" />

          <div className="px-8 py-10">

            {/* ── Logo / Brand ────────────────────────────────────────── */}
            <div className="mb-8 flex justify-center">
              <Logo size="lg" />
            </div>

            {/* ── Welcome ─────────────────────────────────────────────── */}
            <div className="mb-6 text-center">
              <h2 className="text-xl font-bold text-ink">
                مرحباً بعودتك
              </h2>
              <p className="mt-1 text-sm text-muted">
                سجّل دخولك لمساحة عمل شركتك
              </p>
            </div>

            {/* ── Server error ────────────────────────────────────────── */}
            {serverError && (
              <div
                role="alert"
                className="mb-5 flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700"
              >
                <AlertCircle size={15} className="shrink-0" />
                {serverError}
              </div>
            )}

            {/* ── Form ────────────────────────────────────────────────── */}
            <form
              id="login-form"
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="space-y-4"
            >
              {/* Email */}
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-zinc-700">
                  البريد الإلكتروني
                </label>
                <div className={fieldWrap}>
                  <Mail size={16} className={iconCls} />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    disabled={isBusy}
                    className={inputCls}
                    {...register('email')}
                  />
                </div>
                {errors.email && (
                  <p className={errorCls} role="alert">
                    <AlertCircle size={12} />
                    {errors.email.message}
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-zinc-700">
                  كلمة المرور
                </label>
                <div className={`${fieldWrap} flex items-center`}>
                  <Lock size={16} className={iconCls} />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    disabled={isBusy}
                    className={inputCls.replace('pr-4', 'pr-11')}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-500 transition hover:text-zinc-700"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {errors.password && (
                  <p className={errorCls} role="alert">
                    <AlertCircle size={12} />
                    {errors.password.message}
                  </p>
                )}
              </div>

              {/* Submit */}
              <button
                type="submit"
                form="login-form"
                disabled={isBusy}
                id="login-submit-btn"
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-primary-solid py-3 text-sm font-bold text-white shadow-sm transition-all hover:bg-primary-solid-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isBusy ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    جارٍ تسجيل الدخول…
                  </>
                ) : (
                  'تسجيل الدخول'
                )}
              </button>
            </form>

            {/* Footer note */}
            <p className="mt-8 text-center text-sm text-muted" dir="rtl">
              ليس لدى شركتك حساب بعد؟{' '}
              <Link href="/signup" className="font-semibold text-primary-ink hover:text-primary-ink">
                ابدأ تجربة مجانية
              </Link>
            </p>
          </div>
        </div>

        {/* Version */}
        <p className="mt-4 text-center text-[11px] text-zinc-500">
          {BRAND_NAME} · v1.0.0
        </p>
        <LegalLinks className="mt-2" />
      </div>
    </main>
  )
}
