import { z } from 'zod'

/** Digits only, keeping a leading "+" (spaces, dashes, brackets removed). */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim()
  const plus = trimmed.startsWith('+') || trimmed.startsWith('00')
  const digits = trimmed.replace(/\D/g, '').replace(/^00/, '')
  return plus ? `+${digits}` : digits
}

/**
 * Shared by the /signup form (client) and the signUp server action.
 * Messages are Arabic because they are shown as-is.
 */
export const signupSchema = z
  .object({
    companyName: z
      .string()
      .trim()
      .min(2, 'يجب ألا يقل اسم الشركة عن حرفين.')
      .max(100, 'اسم الشركة طويل جداً.'),
    fullName: z
      .string()
      .trim()
      .min(2, 'أدخل اسمك الكامل.')
      .max(100, 'الاسم طويل جداً.'),
    email: z.string().trim().toLowerCase().email('البريد الإلكتروني غير صحيح.'),
    phone: z
      .string()
      .trim()
      .refine((v) => {
        const digits = normalizePhone(v).replace('+', '')
        return digits.length >= 8 && digits.length <= 15
      }, 'رقم الجوال غير صحيح (أدخله مع رمز الدولة، مثال: 201001234567+).'),
    password: z
      .string()
      .min(8, 'يجب ألا تقل كلمة المرور عن 8 أحرف.')
      .max(72, 'كلمة المرور طويلة جداً.')
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'يجب أن تحتوي كلمة المرور على حروف وأرقام.'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'كلمتا المرور غير متطابقتين.',
    path: ['confirmPassword'],
  })

export type SignupInput = z.infer<typeof signupSchema>
