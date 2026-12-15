/**
 * WhatsApp media lives in the PRIVATE `whatsapp_media` bucket, one folder per
 * workspace:  <tenant_id>/outbound/<yyyy-mm>/<file>  (inbound/ likewise).
 * Storage RLS only lets a user read / upload inside their own workspace folder,
 * so media is shown through short-lived signed URLs, never public URLs.
 */
export const WHATSAPP_MEDIA_BUCKET = 'whatsapp_media'

/** How long a signed URL handed to Meta for an outgoing message stays valid. */
export const OUTGOING_MEDIA_URL_TTL_SECONDS = 24 * 60 * 60
/** How long a signed URL used to display media in the inbox stays valid. */
export const DISPLAY_MEDIA_URL_TTL_SECONDS = 60 * 60

const STORAGE_URL_RE = new RegExp(
  `/storage/v1/object/(?:public|sign|authenticated)/${WHATSAPP_MEDIA_BUCKET}/([^?#]+)`,
)

/**
 * Object path inside the bucket for a stored media reference, or null when the
 * value is not one of our storage objects (e.g. an external URL).
 * Accepts a bare path ("<tenant>/outbound/..."), or a public / signed /
 * authenticated Supabase Storage URL (messages saved before the bucket became
 * private hold public URLs).
 */
export function mediaPathFromUrl(value: string | null | undefined): string | null {
  if (!value) return null
  const match = value.match(STORAGE_URL_RE)
  if (match) {
    try {
      return decodeURIComponent(match[1])
    } catch {
      return null
    }
  }
  if (!/^[a-z]+:\/\//i.test(value) && !value.startsWith('/') && value.includes('/')) return value
  return null
}

/** Safe extension for an uploaded file name ("bin" when unknown). */
export function safeExtension(fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'bin'
}

/** Storage path for an outgoing upload, inside the workspace folder. */
export function outboundMediaPath(tenantId: string, fileName: string, now = new Date()): string {
  const yearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  const rand = Math.random().toString(36).slice(2, 10)
  return `${tenantId}/outbound/${yearMonth}/${now.getTime()}_${rand}.${safeExtension(fileName)}`
}
