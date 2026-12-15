// Server-only module: imported from server actions and route handlers only.

/**
 * Gemini client with an ordered fallback chain.
 *
 * Env:
 *   GEMINI_API_KEY            required (server only, never NEXT_PUBLIC_)
 *   GEMINI_MODEL              primary model            (default gemini-3.5-flash-lite)
 *   GEMINI_FALLBACK_MODELS    comma-separated fallbacks, tried in order
 *   GEMINI_CALL_TIMEOUT_MS    per-attempt timeout       (default 8000)
 *   GEMINI_API_BASE_URL       optional override (tests)
 *
 * Behaviour per attempt:
 *   - timeout / 429 / 5xx      → model cooled down for 5 min, next model
 *   - 404 (model not found)    → cooled down + loud error log, next model
 *   - 400 / empty / truncated  → next model (logged)
 *   - 401 / 403                → stop: key problem (AiConfigError)
 *   - prompt blocked by safety → stop (AiBlockedError)
 * Cooled-down models are skipped while any other model is available. The
 * cooldown lives in memory per server instance, which is enough to stop
 * hammering a failing model during a burst.
 */

const DEFAULT_MODEL = 'gemini-3.5-flash-lite'
const DEFAULT_TIMEOUT_MS = 8000
const COOLDOWN_MS = 5 * 60 * 1000

export class AiConfigError extends Error {}
export class AiBlockedError extends Error {}
export class AiUnavailableError extends Error {}

export interface AiUsage {
  promptTokens: number
  outputTokens: number
}

export interface AiResult {
  text: string
  model: string
  usage: AiUsage
  attempts: number
}

/** OpenAPI-subset schema accepted by Gemini structured output. */
export type GeminiSchema = Record<string, unknown>

export interface GenerateOptions {
  system: string
  prompt: string
  /** Ask for JSON matching this schema (responseMimeType application/json). */
  jsonSchema?: GeminiSchema
  maxOutputTokens?: number
  /** Short label for logs, e.g. "lead_analysis". */
  task: string
}

const cooldownUntil = new Map<string, number>()

function config() {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? '')
    .split(',').map((m) => m.trim()).filter(Boolean)
  const chain = Array.from(new Set([primary, ...fallbacks]))
  const timeoutRaw = Number(process.env.GEMINI_CALL_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 1000 ? timeoutRaw : DEFAULT_TIMEOUT_MS
  const baseUrl = (process.env.GEMINI_API_BASE_URL?.trim() || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '')
  return { apiKey, chain, timeoutMs, baseUrl }
}

export function isAiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY?.trim()
}

/** Models in the order they will be tried now (cooled-down ones last). */
function orderedChain(chain: string[]): string[] {
  const now = Date.now()
  const ready = chain.filter((m) => (cooldownUntil.get(m) ?? 0) <= now)
  const cooling = chain.filter((m) => (cooldownUntil.get(m) ?? 0) > now)
  return ready.length > 0 ? ready : cooling
}

function log(level: 'warn' | 'error' | 'info', event: string, data: Record<string, unknown>) {
  const line = JSON.stringify({ scope: 'ai', event, ...data })
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

type Attempt =
  | { ok: true; text: string; usage: AiUsage }
  | { ok: false; kind: 'retry' | 'cooldown' | 'auth' | 'blocked'; reason: string; status?: number }

async function callModel(
  model: string,
  opts: GenerateOptions,
  cfg: ReturnType<typeof config>,
): Promise<Attempt> {
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
    generationConfig: {
      maxOutputTokens: opts.maxOutputTokens ?? 2048,
      ...(opts.jsonSchema
        ? { responseMimeType: 'application/json', responseSchema: opts.jsonSchema }
        : {}),
    },
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs)
  let res: Response
  try {
    res = await fetch(`${cfg.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey! },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    })
  } catch (err) {
    const aborted = (err as Error)?.name === 'AbortError'
    return { ok: false, kind: 'cooldown', reason: aborted ? `timeout after ${cfg.timeoutMs}ms` : `network: ${(err as Error)?.message}` }
  } finally {
    clearTimeout(timer)
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    if (res.status === 401 || res.status === 403) return { ok: false, kind: 'auth', status: res.status, reason: detail }
    if (res.status === 404 || res.status === 429 || res.status >= 500) {
      return { ok: false, kind: 'cooldown', status: res.status, reason: detail }
    }
    return { ok: false, kind: 'retry', status: res.status, reason: detail }
  }

  let json: any
  try {
    json = await res.json()
  } catch {
    return { ok: false, kind: 'retry', reason: 'invalid JSON response' }
  }

  if (json?.promptFeedback?.blockReason) {
    return { ok: false, kind: 'blocked', reason: String(json.promptFeedback.blockReason) }
  }
  const candidate = json?.candidates?.[0]
  const text = (candidate?.content?.parts ?? [])
    .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
    .map((p: any) => p.text)
    .join('')
    .trim()
  const finish = String(candidate?.finishReason ?? '')
  if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || finish === 'BLOCKLIST') {
    return { ok: false, kind: 'blocked', reason: finish }
  }
  if (!text) return { ok: false, kind: 'retry', reason: `empty response (${finish || 'no finishReason'})` }
  if (finish === 'MAX_TOKENS' && opts.jsonSchema) {
    return { ok: false, kind: 'retry', reason: 'truncated JSON (MAX_TOKENS)' }
  }

  const usage: AiUsage = {
    promptTokens: Number(json?.usageMetadata?.promptTokenCount) || 0,
    outputTokens: (Number(json?.usageMetadata?.candidatesTokenCount) || 0) + (Number(json?.usageMetadata?.thoughtsTokenCount) || 0),
  }
  return { ok: true, text, usage }
}

/** Generate text (or JSON text when jsonSchema is given) with automatic failover. */
export async function generate(opts: GenerateOptions): Promise<AiResult> {
  const cfg = config()
  if (!cfg.apiKey) throw new AiConfigError('GEMINI_API_KEY is not set')

  const models = orderedChain(cfg.chain)
  let attempts = 0
  let lastReason = ''
  for (const model of models) {
    attempts++
    const started = Date.now()
    const r = await callModel(model, opts, cfg)
    const ms = Date.now() - started

    if (r.ok) {
      if (attempts > 1) log('warn', 'ai_served_by_fallback', { task: opts.task, model, attempts })
      return { text: r.text, model, usage: r.usage, attempts }
    }

    lastReason = r.reason
    if (r.kind === 'auth') {
      log('error', 'ai_auth_failed', { task: opts.task, model, status: r.status, reason: r.reason })
      throw new AiConfigError('Gemini rejected the API key')
    }
    if (r.kind === 'blocked') {
      log('warn', 'ai_blocked', { task: opts.task, model, reason: r.reason })
      throw new AiBlockedError(r.reason)
    }
    if (r.kind === 'cooldown') {
      cooldownUntil.set(model, Date.now() + COOLDOWN_MS)
    }
    // 404 means the model name is wrong or the model was retired: make it loud.
    log(r.status === 404 ? 'error' : 'warn', r.status === 404 ? 'ai_model_not_found' : 'ai_attempt_failed', {
      task: opts.task, model, status: r.status, reason: r.reason, ms, next: models[attempts] ?? null,
    })
  }
  throw new AiUnavailableError(lastReason || 'all models failed')
}

/** Test hook: clear cooldowns between test cases. */
export function _resetAiCooldowns() {
  cooldownUntil.clear()
}
