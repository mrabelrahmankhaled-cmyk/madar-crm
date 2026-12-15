/**
 * App-wide display locale and time zone.
 *
 * - Arabic text with Latin digits (0-9): `ar-EG-u-nu-latn`. Arabic-Indic digits
 *   ("٠" looks like a dot) are avoided across the product.
 * - One display time zone for every date, on the server (Vercel runs in UTC)
 *   and in the browser, so server-rendered pages show local time and there is
 *   no hydration mismatch. Configure with NEXT_PUBLIC_APP_TIMEZONE
 *   (IANA name, e.g. "Asia/Riyadh"); default "Africa/Cairo".
 */
export const APP_LOCALE = 'ar-EG-u-nu-latn'
export const APP_TIME_ZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE?.trim() || 'Africa/Cairo'

/** Calendar date (YYYY-MM-DD) of an instant in the app time zone. */
export function appDateKey(value: Date | string | number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value))
}

/**
 * Whole calendar days from today to `value` in the app time zone
 * (0 = today, 1 = tomorrow, negative = past). Not affected by the time of day.
 */
export function calendarDaysUntil(value: Date | string | number, now: Date = new Date()): number {
  const toUtcMidnight = (key: string) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10))
  return Math.round((toUtcMidnight(appDateKey(value)) - toUtcMidnight(appDateKey(now))) / 86_400_000)
}

/** Offset (ms) of the app time zone from UTC at a given instant. */
function appTzOffsetMs(at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIME_ZONE, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  )
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return asUtc - Math.floor(at.getTime() / 1000) * 1000
}

/**
 * 23:59:59 of a calendar date (YYYY-MM-DD) in the app time zone, as an ISO
 * instant. Used when an admin picks an end date, so "10 Jan" means the end of
 * 10 Jan locally (not in the server's UTC clock).
 */
export function endOfDayInAppTz(dateKey: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!m) return null
  const naiveUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], 23, 59, 59)
  const offset = appTzOffsetMs(new Date(naiveUtc))
  return new Date(naiveUtc - offset).toISOString()
}

/** 00:00:00 of a calendar date (YYYY-MM-DD) in the app time zone, as a Date. */
export function startOfDayInAppTz(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  const naiveUtc = Date.UTC(y, m - 1, d, 0, 0, 0)
  // the offset can differ around DST changes; evaluate it at the target instant
  const guess = naiveUtc - appTzOffsetMs(new Date(naiveUtc))
  return new Date(naiveUtc - appTzOffsetMs(new Date(guess)))
}

/** Adds whole calendar days to a YYYY-MM-DD key. */
export function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return t.toISOString().slice(0, 10)
}
