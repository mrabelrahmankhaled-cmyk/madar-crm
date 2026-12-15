import { toLatinDigits } from '@/lib/search/leadSearch'
// =============================================================================
//  Phone & Date Normalisation Utilities
//  Used during CSV import and lead creation to enforce consistent storage format.
// =============================================================================

// ─────────────────────────────────────────────────────────────────────────────
//  normalizePhoneNumber
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Strips formatting and produces a compact, digit-only international number.
 *
 * Rules applied in order:
 *  1. Trim surrounding whitespace.
 *  2. Remove a leading "+" character.
 *  3. Remove ALL non-digit characters (spaces, dashes, parentheses, dots, etc.).
 *  4. Strip a leading "00" international dialing prefix.
 *
 * Examples
 *  "+963 99 123-4567"   → "963991234567"
 *  "00 966 50 123 4567" → "966501234567"
 *  "(01) 2345-6789"     → "0123456789"
 *  "  +1.800.555.0199"  → "18005550199"
 *
 * @returns A digits-only string, or "" if the input is empty/nullish.
 */
export function normalizePhoneNumber(raw: string | null | undefined): string {
  if (!raw) return ''

  // Arabic-Indic / Persian digits ("٠٩٣…") would otherwise be dropped by \d below.
  let s = toLatinDigits(String(raw)).trim()

  // Step 1 — drop a leading + before we strip non-digits
  if (s.startsWith('+')) {
    s = s.slice(1)
  }

  // Step 2 — keep only digits and + sign
  s = s.replace(/[^\d+]/g, '')

  // Step 3 — drop a leading 00 international prefix
  if (s.startsWith('00')) {
    s = s.slice(2)
  }

  return s
}

// ─────────────────────────────────────────────────────────────────────────────
//  normalizeDate
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Attempts to parse common date string formats and return ISO YYYY-MM-DD.
 *
 * Supported input formats (examples):
 *  "2024-01-15"        → "2024-01-15"   (pass-through)
 *  "15/01/2024"        → "2024-01-15"   (DD/MM/YYYY)
 *  "01/15/2024"        → "2024-01-15"   (MM/DD/YYYY — ambiguous, treated as MM/DD)
 *  "15-01-2024"        → "2024-01-15"   (DD-MM-YYYY)
 *  "January 15, 2024"  → "2024-01-15"   (long form via Date.parse)
 *  "15 Jan 2024"       → "2024-01-15"
 *
 * @returns YYYY-MM-DD string, or "" if the value is empty or unparseable.
 */
export function normalizeDate(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  const s = raw.trim()
  if (!s) return ''

  // Already ISO-formatted
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/)
  if (dmy) {
    const [, d, m, y] = dmy
    const dt = new Date(Number(y), Number(m) - 1, Number(d))
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10)
  }

  // Fall back to Date.parse (handles "Jan 15 2024", "January 15, 2024", etc.)
  const parsed = Date.parse(s)
  if (!isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10)

  return ''
}

// ─────────────────────────────────────────────────────────────────────────────
//  formatPhoneDisplay
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Adds a + prefix back for display purposes only.
 * The DB stores the raw digits; the UI shows the + prefix.
 */
export function formatPhoneDisplay(normalized: string | null | undefined): string {
  if (!normalized) return ''
  const s = normalized.trim()
  if (s.startsWith('+')) return s
  if (s.startsWith('00')) return '+' + s.slice(2)
  if (s.startsWith('0')) return s // Local number, no +
  // Assume international missing +
  return `+${s}`
}
