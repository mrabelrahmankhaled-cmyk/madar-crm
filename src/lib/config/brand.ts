// Product branding. Set NEXT_PUBLIC_BRAND_NAME / NEXT_PUBLIC_BRAND_TAGLINE in the
// environment to rename the product without touching code.
// Per-company branding (logo/name) comes from the companies table.
export const DEFAULT_BRAND_NAME = 'مدار'
export const BRAND_NAME = process.env.NEXT_PUBLIC_BRAND_NAME?.trim() || DEFAULT_BRAND_NAME
export const BRAND_TAGLINE =
  process.env.NEXT_PUBLIC_BRAND_TAGLINE?.trim() || 'نظام إدارة العملاء والمبيعات لفرق المبيعات العربية'
/** Brand colour used where CSS variables aren't available (manifest, emails). */
export const BRAND_PRIMARY_HEX = '#059669'
