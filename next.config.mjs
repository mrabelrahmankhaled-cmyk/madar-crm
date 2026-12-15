/** @type {import('next').NextConfig} */

// Origins the browser talks to directly (Supabase REST / Realtime / Storage,
// and the optional WhatsApp service used by the inbox).
const originOf = (url) => {
  try {
    return url ? new URL(url).origin : null
  } catch {
    return null
  }
}
const supabaseOrigin = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL)
const waServiceOrigin = originOf(process.env.NEXT_PUBLIC_WA_SERVICE_URL)
const supabaseWs = supabaseOrigin ? supabaseOrigin.replace(/^http/, 'ws') : null
const list = (...items) => items.filter(Boolean).join(' ')

// Content-Security-Policy — REPORT-ONLY for now: browsers log violations in
// the console but block nothing. Switch the header name to
// "Content-Security-Policy" once a few days of real use show no violations.
// 'unsafe-inline' for scripts is required by the Next.js App Router's inline
// bootstrap scripts (removing it needs per-request nonces).
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${list("'self'", 'data:', 'blob:', supabaseOrigin)}`,
  `media-src ${list("'self'", 'blob:', supabaseOrigin)}`,
  "font-src 'self' data:",
  `connect-src ${list("'self'", supabaseOrigin, supabaseWs, waServiceOrigin)}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join('; ')

const securityHeaders = [
  // Clickjacking: no page of the app may be framed (CSP frame-ancestors is
  // the modern equivalent; X-Frame-Options covers older browsers).
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // HTTPS only for two years (Vercel serves HTTPS; no "preload" on purpose).
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // Browser features the app does not use. clipboard-write stays allowed
  // ("copy" buttons); WhatsApp media is picked from files, not recorded.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Content-Security-Policy-Report-Only', value: csp },
]

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Was 20mb. The only large payload, the lead import, is now sent in
      // ~1 MB chunks (ImportWizardClient → bulkImportLeads), and the Excel
      // export no longer uploads rows. 2 MB leaves a 2x margin.
      bodySizeLimit: '2mb',
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
};

export default nextConfig;
