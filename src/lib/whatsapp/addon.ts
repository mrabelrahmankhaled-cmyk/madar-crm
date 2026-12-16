// Server-only: the paid WhatsApp add-on of a workspace (tenants columns, set by
// the platform admin). Enforced in settings, inbox / send and the webhook; the
// database also enforces it when a number is added (zz_wa_number_limit).
export type WhatsAppAddon = { enabled: boolean; maxNumbers: number; usedNumbers: number }

export const ADDON_DISABLED_MESSAGE = 'ميزة واتساب مدفوعة وغير مفعّلة لشركتك. تواصل معنا لتفعيل باقة واتساب.'
export const ADDON_LIMIT_MESSAGE = (max: number) => `وصلت إلى الحد الأقصى لأرقام واتساب في باقتك (${max}). تواصل معنا لزيادة عدد الأرقام.`

/** admin: tenant-scoped service client (tenants is a global table, read by id). */
export async function getWhatsAppAddon(admin: any, tenantId: string): Promise<WhatsAppAddon> {
  const [{ data: t }, { data: rows }] = await Promise.all([
    admin.from('tenants').select('whatsapp_addon_enabled, max_whatsapp_numbers').eq('id', tenantId).maybeSingle(),
    admin.from('phone_accounts').select('id').eq('is_deleted', false),
  ])
  return {
    enabled: !!t?.whatsapp_addon_enabled,
    maxNumbers: Number(t?.max_whatsapp_numbers ?? 0),
    usedNumbers: (rows ?? []).length,
  }
}

/** Maps the database trigger errors (zz_wa_number_limit) to Arabic. */
export function addonErrorMessage(error: { message?: string } | null | undefined, max: number): string | null {
  const msg = error?.message ?? ''
  if (msg.includes('WA_ADDON_DISABLED')) return ADDON_DISABLED_MESSAGE
  if (msg.includes('WA_NUMBER_LIMIT')) return ADDON_LIMIT_MESSAGE(max)
  return null
}
