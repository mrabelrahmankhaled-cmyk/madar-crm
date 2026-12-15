'use client'

/**
 * Reads the first worksheet of an .xlsx file in the browser.
 *
 * Replaces SheetJS `xlsx@0.18.5` (unmaintained on npm, prototype-pollution and
 * ReDoS advisories). Uses exceljs (already a dependency for exports), loaded
 * on demand so it is not part of any page bundle.
 *
 * Output matches what the import wizard expects from a sheet:
 *  - row 1 = headers (trimmed; duplicates get "_2", "_3", …; empty -> "عمود N")
 *  - one object per non-empty row, every value a string ('' when empty)
 *  - numbers as written ("963932745657", not 9.6E+11); dates as YYYY-MM-DD
 */
export async function readFirstSheet(file: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  const sheet = workbook.worksheets[0]
  if (!sheet) return { headers: [], rows: [] }

  const headerRow = sheet.getRow(1)
  const width = Math.max(headerRow.cellCount, sheet.columnCount)
  const headers: string[] = []
  const seen = new Map<string, number>()
  for (let c = 1; c <= width; c++) {
    let h = cellToString(headerRow.getCell(c).value).trim()
    if (!h) h = `عمود ${c}`
    const n = (seen.get(h) ?? 0) + 1
    seen.set(h, n)
    headers.push(n > 1 ? `${h}_${n}` : h)
  }
  // Drop trailing auto-named empty columns
  while (headers.length && /^عمود \d+$/.test(headers[headers.length - 1]) && !columnHasData(sheet, headers.length)) {
    headers.pop()
  }

  const rows: Record<string, string>[] = []
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r)
    const obj: Record<string, string> = {}
    let hasValue = false
    headers.forEach((h, i) => {
      const v = cellToString(row.getCell(i + 1).value)
      obj[h] = v
      if (v.trim() !== '') hasValue = true
    })
    if (hasValue) rows.push(obj)
  }
  return { headers, rows }
}

function columnHasData(sheet: any, col: number): boolean {
  for (let r = 2; r <= sheet.rowCount; r++) {
    if (cellToString(sheet.getRow(r).getCell(col).value).trim() !== '') return true
  }
  return false
}

/** exceljs cell value -> plain string. */
export function cellToString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') return Number.isInteger(value) ? value.toFixed(0) : String(value)
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  if (typeof value === 'object') {
    const v = value as Record<string, any>
    if (Array.isArray(v.richText)) return v.richText.map((t: any) => t?.text ?? '').join('')
    if ('result' in v) return cellToString(v.result) // formula
    if ('text' in v) return cellToString(v.text) // hyperlink
    if ('error' in v) return ''
  }
  return String(value)
}
