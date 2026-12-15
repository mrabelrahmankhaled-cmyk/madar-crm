/**
 * Spreadsheet formula injection ("CSV injection") protection for exports.
 *
 * CSV: Excel / Sheets run a cell as a formula when it starts with = + - @ or
 * a tab / carriage return. Such values get a leading apostrophe so they are
 * shown as text. Plain numbers and phone numbers ("+963 932-745", "-12.5")
 * are left alone: they cannot run anything and users expect them unchanged.
 *
 * XLSX (exceljs): strings are stored as text and never executed, but exceljs
 * turns an OBJECT value such as {formula: "..."} into a live formula, and
 * custom_data is free JSON. Every value is therefore reduced to a plain
 * string / number / boolean / Date before it reaches a cell.
 */
const FORMULA_START = /^[=+\-@\t\r]/
const NUMBER_OR_PHONE = /^[+-]?[\d\s().\-\/]+$/

export function neutralizeFormula(value: string): string {
  if (!FORMULA_START.test(value)) return value
  if (NUMBER_OR_PHONE.test(value) && /\d/.test(value)) return value
  return `'${value}`
}

/** One CSV field: neutralized, quoted, inner quotes doubled. */
export function csvField(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value)
  return `"${neutralizeFormula(s).replace(/"/g, '""')}"`
}

/** A value that is safe to assign to an exceljs cell. */
export function xlsxCellValue(value: unknown): string | number | boolean | Date {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? value : ''
  if (typeof value === 'boolean') return value
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : value
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}
