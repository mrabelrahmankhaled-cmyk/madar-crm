'use server'

import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import type { AppRole } from '@/types/database'
import { signupSchema, normalizePhone, type SignupInput } from '@/lib/validations/signup.schema'

// ─────────────────────────────────────────────────────────────────────────────
//  Login schema
// ─────────────────────────────────────────────────────────────────────────────
const loginSchema = z.object({
  email: z
    .string({ required_error: 'البريد الإلكتروني مطلوب' })
    .email('أدخل بريداً إلكترونياً صحيحاً')
    .trim()
    .toLowerCase(),
  password: z
    .string({ required_error: 'كلمة المرور مطلوبة' })
    .min(6, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل'),
})

export type LoginInput = z.infer<typeof loginSchema>

// ─────────────────────────────────────────────────────────────────────────────
//  logIn — authenticate and redirect based on role
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Authenticates the user with Supabase Auth, resolves their role,
 * and redirects to the appropriate starting page.
 *
 * Role routing:
 *   ADMIN / DATA_MANAGER    → /settings/fields
 *   SALES_SUPERVISOR / SALES_REP → /leads
 */
export async function logIn(
  rawData: LoginInput,
): Promise<{ success: false; error: string }> {
  // 1. Validate
  const parsed = loginSchema.safeParse(rawData)
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? 'Invalid input'
    return { success: false, error: first }
  }

  const { email, password } = parsed.data
  const supabase = createClient()

  // 2. Sign in
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (signInError) {
    // Return a generic message — never expose Supabase internals
    if (/email not confirmed/i.test(signInError.message)) {
      return {
        success: false,
        error: 'يرجى تأكيد بريدك الإلكتروني أولاً عبر الرابط المرسل إليك.',
      }
    }
    return {
      success: false,
      error:
        signInError.message.includes('Invalid login')
          ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
          : 'تعذّر تسجيل الدخول حالياً. حاول مرة أخرى بعد قليل.',
    }
  }

  // 3. Resolve role for redirect decision
  const {
    data: { user },
  } = await supabase.auth.getUser()

  let role: AppRole = 'SALES_REP'

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single<{ role: AppRole }>()

    if (profile?.role) role = profile.role
  }

  // 4. Platform (SaaS owner) accounts land on their panel.
  const { data: isPlatformAdmin } = await (supabase.rpc as any)('is_platform_admin')
  if (isPlatformAdmin === true) redirect('/super-admin')

  // 5. Permission-based redirect
  const { data: hasPerm } = await (supabase.rpc as any)('has_permission', { req_permission: 'manage_users' })

  const destination =
    hasPerm
      ? '/reports'
      : '/leads'

  redirect(destination)
}

// ─────────────────────────────────────────────────────────────────────────────
//  logOut — sign out and redirect to login
// ─────────────────────────────────────────────────────────────────────────────

export async function logOut(): Promise<void> {
  const supabase = createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

// ─────────────────────────────────────────────────────────────────────────────
//  signUp — self-serve company registration (14-day trial)
// ─────────────────────────────────────────────────────────────────────────────

export type SignUpResult =
  | { success: true; needsConfirmation: true; email: string }
  | { success: false; error: string; fieldErrors?: Partial<Record<keyof SignupInput, string>> }

function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '')
  if (configured) return configured
  const h = headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

/**
 * Creates the company admin account. The database trigger (handle_new_user)
 * provisions the workspace on a 14-day trial from user_metadata.company_name.
 *
 * - Email confirmation ON  -> returns needsConfirmation; the link in the email
 *   lands on /auth/callback, which signs the user in and opens the app.
 * - Email confirmation OFF -> a session is returned and we redirect straight in.
 */
export async function signUp(raw: SignupInput): Promise<SignUpResult> {
  const parsed = signupSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { success: false, error: 'يرجى مراجعة البيانات المطلوبة.', fieldErrors }
  }

  const { companyName, fullName, email, phone, password } = parsed.data
  const supabase = createClient()

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${siteUrl()}/auth/callback?next=/`,
      data: {
        full_name: fullName,
        company_name: companyName,
        phone: normalizePhone(phone),
      },
    },
  })

  if (error) {
    console.error('[signUp]', error.message)
    const msg = error.message.toLowerCase()
    if (msg.includes('already registered') || msg.includes('already been registered')) {
      return { success: false, error: 'هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.', fieldErrors: { email: 'البريد مسجل بالفعل.' } }
    }
    if (msg.includes('signups not allowed') || msg.includes('signup is disabled')) {
      return { success: false, error: 'التسجيل مغلق حالياً. تواصل معنا لفتح حساب لشركتك.' }
    }
    if (msg.includes('rate limit') || msg.includes('too many')) {
      return { success: false, error: 'محاولات كثيرة في وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.' }
    }
    if (msg.includes('password')) {
      return { success: false, error: 'كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل تحتوي على حروف وأرقام.', fieldErrors: { password: 'كلمة المرور ضعيفة.' } }
    }
    return { success: false, error: 'تعذّر إنشاء الحساب حالياً. حاول مرة أخرى بعد قليل.' }
  }

  // With confirmations ON, Supabase hides "email exists" by returning a user
  // with no identities instead of an error.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { success: false, error: 'هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.', fieldErrors: { email: 'البريد مسجل بالفعل.' } }
  }

  if (data.session) {
    // Confirmations disabled: already signed in.
    redirect('/')
  }

  return { success: true, needsConfirmation: true, email }
}

/** Re-sends the signup confirmation email (shown on the "check your inbox" screen). */
export async function resendConfirmation(email: string): Promise<{ success: boolean; error?: string }> {
  const parsed = z.string().trim().toLowerCase().email().safeParse(email)
  if (!parsed.success) return { success: false, error: 'البريد الإلكتروني غير صحيح.' }
  const supabase = createClient()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: parsed.data,
    options: { emailRedirectTo: `${siteUrl()}/auth/callback?next=/` },
  })
  if (error) {
    return {
      success: false,
      error: /rate limit|too many|seconds/i.test(error.message)
        ? 'انتظر دقيقة قبل طلب رسالة جديدة.'
        : 'تعذّرت إعادة الإرسال حالياً.',
    }
  }
  return { success: true }
}
