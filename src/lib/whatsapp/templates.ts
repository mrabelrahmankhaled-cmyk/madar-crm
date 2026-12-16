// Approved message templates of a WABA: fetch (cached), describe, render.
// Pure helpers (parse / render / build) are safe on the client; fetching is server-only.
export type RawTemplate = {
  id?: string
  name: string
  language: string
  status?: string
  category?: string
  parameter_format?: 'POSITIONAL' | 'NAMED'
  components?: any[]
}

export type TemplateView = {
  key: string // name|language
  name: string
  language: string
  category: string | null
  header: string | null
  body: string
  footer: string | null
  buttons: string[]
  headerParams: string[]
  bodyParams: string[]
  named: boolean
  /** Why it cannot be sent from the inbox (media header, dynamic buttons, ...). */
  unsupported: string | null
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g

export function placeholders(text: string | null | undefined): string[] {
  const out: string[] = []
  const re = new RegExp(PLACEHOLDER.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text ?? '')) !== null) if (!out.includes(m[1])) out.push(m[1])
  return out
}

export function describeTemplate(t: RawTemplate): TemplateView {
  const comps = Array.isArray(t.components) ? t.components : []
  const header = comps.find((c) => String(c?.type).toUpperCase() === 'HEADER')
  const body = comps.find((c) => String(c?.type).toUpperCase() === 'BODY')
  const footer = comps.find((c) => String(c?.type).toUpperCase() === 'FOOTER')
  const buttons = comps.find((c) => String(c?.type).toUpperCase() === 'BUTTONS')
  let unsupported: string | null = null

  const headerFormat = header ? String(header.format || 'TEXT').toUpperCase() : null
  if (headerFormat && headerFormat !== 'TEXT') unsupported = 'القالب يحتوي على رأس وسائط (صورة / فيديو / مستند) غير مدعوم من صندوق الوارد حاليًا.'
  const btns: string[] = []
  for (const b of Array.isArray(buttons?.buttons) ? buttons.buttons : []) {
    const type = String(b?.type || '').toUpperCase()
    btns.push(String(b?.text ?? type))
    if (type === 'URL' && placeholders(b?.url).length) unsupported ??= 'القالب يحتوي على زر رابط متغير غير مدعوم حاليًا.'
    else if (!['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(type)) unsupported ??= `القالب يحتوي على زر من نوع ${type} غير مدعوم حاليًا.`
  }
  for (const c of comps) {
    const type = String(c?.type || '').toUpperCase()
    if (!['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(type)) unsupported ??= `مكوّن ${type} غير مدعوم حاليًا.`
  }

  const headerText = headerFormat === 'TEXT' ? String(header?.text ?? '') || null : null
  const bodyText = String(body?.text ?? '')
  const bodyParams = placeholders(bodyText)
  const headerParams = placeholders(headerText)
  return {
    key: `${t.name}|${t.language}`,
    name: t.name,
    language: t.language,
    category: t.category ?? null,
    header: headerText,
    body: bodyText,
    footer: footer?.text ? String(footer.text) : null,
    buttons: btns,
    headerParams,
    bodyParams,
    named: t.parameter_format === 'NAMED' || [...headerParams, ...bodyParams].some((p) => !/^\d+$/.test(p)),
    unsupported,
  }
}

/** Meta rejects new lines, tabs and 4+ spaces inside parameters. */
export function cleanParam(v: string): string {
  return v.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 1024)
}

function fill(text: string | null, names: string[], values: string[]): string | null {
  if (text == null) return null
  const map = new Map(names.map((n, i) => [n, values[i] ?? '']))
  return text.replace(PLACEHOLDER, (_, n) => (map.has(n) ? map.get(n)! || `{{${n}}}` : `{{${n}}}`))
}

/** The text the customer receives (stored in messages.text_body). */
export function renderTemplate(t: TemplateView, headerValues: string[], bodyValues: string[]): string {
  return [
    fill(t.header, t.headerParams, headerValues.map(cleanParam)),
    fill(t.body, t.bodyParams, bodyValues.map(cleanParam)),
    t.footer,
  ].filter((x) => x && x.trim()).join('\n\n')
}

/** "components" of the Cloud API template message. */
export function buildTemplateComponents(t: TemplateView, headerValues: string[], bodyValues: string[]): any[] {
  const param = (name: string, value: string) =>
    t.named ? { type: 'text', parameter_name: name, text: cleanParam(value) } : { type: 'text', text: cleanParam(value) }
  const out: any[] = []
  if (t.headerParams.length) out.push({ type: 'header', parameters: t.headerParams.map((n, i) => param(n, headerValues[i] ?? '')) })
  if (t.bodyParams.length) out.push({ type: 'body', parameters: t.bodyParams.map((n, i) => param(n, bodyValues[i] ?? '')) })
  return out
}

/** Missing values, as an Arabic message (null when complete). */
export function missingParams(t: TemplateView, headerValues: string[], bodyValues: string[]): string | null {
  const missing = [
    ...t.headerParams.filter((_, i) => !cleanParam(headerValues[i] ?? '')).map((n) => `رأس {{${n}}}`),
    ...t.bodyParams.filter((_, i) => !cleanParam(bodyValues[i] ?? '')).map((n) => `{{${n}}}`),
  ]
  return missing.length ? `املأ قيم المتغيرات: ${missing.join('، ')}` : null
}
