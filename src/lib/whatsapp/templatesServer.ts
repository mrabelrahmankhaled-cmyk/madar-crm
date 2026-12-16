// Server-only: approved templates of a WABA, cached per number for 10 minutes.
import { graphCall, graphErrorMessage } from '@/lib/whatsapp/graph'
import { describeTemplate, type RawTemplate, type TemplateView } from '@/lib/whatsapp/templates'

const TTL_MS = 10 * 60 * 1000
const MAX_PAGES = 5
const cache = new Map<string, { at: number; templates: TemplateView[] }>()

export async function approvedTemplates(
  accountId: string,
  wabaId: string,
  creds: { accessToken: string; appSecret: string },
  opts: { refresh?: boolean } = {},
): Promise<{ ok: true; templates: TemplateView[]; cached: boolean } | { ok: false; error: string }> {
  const hit = cache.get(accountId)
  if (!opts.refresh && hit && Date.now() - hit.at < TTL_MS) return { ok: true, templates: hit.templates, cached: true }

  const all: RawTemplate[] = []
  let after: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await graphCall<{ data?: RawTemplate[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      'GET', `${encodeURIComponent(wabaId)}/message_templates`, creds,
      { query: { fields: 'name,language,status,category,components,parameter_format', status: 'APPROVED', limit: '100', ...(after ? { after } : {}) } },
    )
    if (!r.ok) return { ok: false, error: graphErrorMessage(r.error) }
    all.push(...(r.data.data ?? []).filter((t) => !t.status || t.status === 'APPROVED'))
    after = r.data.paging?.next ? r.data.paging?.cursors?.after : undefined
    if (!after) break
  }
  const templates = all.map(describeTemplate).sort((a, b) => a.name.localeCompare(b.name))
  cache.set(accountId, { at: Date.now(), templates })
  return { ok: true, templates, cached: false }
}

export function forgetTemplates(accountId: string): void {
  cache.delete(accountId)
}
