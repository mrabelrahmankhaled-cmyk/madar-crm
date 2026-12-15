/**
 * Notification links must stay inside the app: a path starting with a single
 * "/" (no "//host", no "/\host", no scheme). Anything else is dropped.
 * Used when a notification is created AND again when it is clicked.
 */
export function safeInternalLink(link: string | null | undefined): string | null {
  if (typeof link !== 'string') return null
  const v = link.trim()
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return null
  if (/[\u0000-\u001f\s]/.test(v) || v.length > 500) return null
  return v
}
