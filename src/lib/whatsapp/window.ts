// The 24-hour customer service window (client + server).
// Free-form messages (text, media) are allowed for 24 hours after the
// customer's last message; after that only approved templates.
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000

export type WindowState =
  | { open: true; remainingMs: number; closesAt: string }
  | { open: false; reason: 'expired' | 'no_inbound' }

export function serviceWindow(lastInboundAt: string | null | undefined, now: number = Date.now()): WindowState {
  if (!lastInboundAt) return { open: false, reason: 'no_inbound' }
  const t = new Date(lastInboundAt).getTime()
  if (!Number.isFinite(t)) return { open: false, reason: 'no_inbound' }
  const closes = t + SERVICE_WINDOW_MS
  return closes > now
    ? { open: true, remainingMs: closes - now, closesAt: new Date(closes).toISOString() }
    : { open: false, reason: 'expired' }
}

/** "متبقٍ 23 س 12 د" style label. */
export function windowLabel(w: WindowState): string {
  if (!w.open) {
    return w.reason === 'expired'
      ? 'انتهت نافذة الـ 24 ساعة: أرسل قالبًا معتمدًا'
      : 'لم يراسلك العميل بعد: ابدأ بقالب معتمد'
  }
  const mins = Math.max(1, Math.floor(w.remainingMs / 60000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `نافذة الرد المجاني: متبقٍ ${h} س ${m} د` : `نافذة الرد المجاني: متبقٍ ${m} دقيقة`
}
