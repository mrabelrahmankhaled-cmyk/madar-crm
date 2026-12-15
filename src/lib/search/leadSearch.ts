/**
 * Lead search helpers (server side).
 *
 * Phones are stored digits-only ("963932745657") and shown as "+963…", so a
 * pasted "+963 932-745-657", "(0932) 745 657" or "٠٩٣٢٧٤٥٦٥٧" must be reduced
 * to digits before it is compared with unified_phone.
 *
 * Values are passed to PostgREST inside an `or=(...)` filter, where `,` `(` `)`
 * `"` and `\` have meaning, and to ILIKE, where `%` `_` `\` are wildcards /
 * escapes. Everything user-typed is escaped for both layers.
 */

const ARABIC_INDIC = /[٠-٩]/g // ٠-٩
const PERSIAN = /[۰-۹]/g // ۰-۹
const BIDI_MARKS = /[‎‏‪-‮⁦-⁩؜]/g

/** "٠٩٣" → "093" (Arabic-Indic and Persian digits to ASCII). */
export function toLatinDigits(value: string): string {
  return value
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(PERSIAN, (d) => String(d.charCodeAt(0) - 0x06f0))
}

/** Trimmed, Latin digits, no invisible direction marks, single spaces, max 100 chars. */
export function cleanSearchTerm(raw: string | null | undefined): string {
  if (!raw) return ''
  return toLatinDigits(String(raw))
    .replace(BIDI_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
}

/** True when the term is only phone characters and has at least 3 digits. */
export function isPhoneLike(term: string): boolean {
  return /^[\d\s+\-().\/]+$/.test(term) && (term.match(/\d/g) || []).length >= 3
}

/**
 * Digit strings to look for in unified_phone. Stored numbers have no "+" and
 * no "00" prefix; a local "0932…" should still find "963932…".
 */
export function phoneSearchCandidates(term: string): string[] {
  let digits = term.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  const out = new Set<string>()
  if (digits.length >= 3) out.add(digits)
  if (digits.startsWith('0') && digits.length > 3) out.add(digits.replace(/^0+/, ''))
  return Array.from(out).filter((d) => d.length >= 3)
}

/** Escape ILIKE wildcards so they match literally (Postgres default escape is "\"). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Double-quote a value for a PostgREST logic filter (`or=(...)`). */
export function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** `column.ilike."%term%"` with the term matched literally. */
function containsFilter(column: string, term: string): string {
  return `${column}.ilike.${quotePostgrestValue(`%${escapeLike(term)}%`)}`
}

/**
 * The `or` filter for a lead search box (name or phone), or null when there is
 * nothing to search for. "*" is dropped: PostgREST treats it as a wildcard.
 */
export function buildLeadSearchOrFilter(raw: string | null | undefined): string | null {
  const term = cleanSearchTerm(raw).replace(/\*/g, '').trim()
  if (!term) return null

  if (isPhoneLike(term)) {
    const candidates = phoneSearchCandidates(term)
    if (candidates.length === 0) return null
    return candidates.map((d) => containsFilter('unified_phone', d)).join(',')
  }

  const parts = [containsFilter('lead_name', term)]
  // Mixed input such as "Ahmed 0932": also try its digits against the phone.
  const digits = term.replace(/\D/g, '')
  if (digits.length >= 3) {
    for (const d of phoneSearchCandidates(digits)) parts.push(containsFilter('unified_phone', d))
  }
  return parts.join(',')
}

/** ILIKE "contains" pattern for a single-column `.ilike()` filter. */
export function containsPattern(raw: string | null | undefined): string | null {
  const term = cleanSearchTerm(raw).replace(/\*/g, '').trim()
  return term ? `%${escapeLike(term)}%` : null
}
