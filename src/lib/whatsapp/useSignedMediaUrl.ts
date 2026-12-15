'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { DISPLAY_MEDIA_URL_TTL_SECONDS, WHATSAPP_MEDIA_BUCKET, mediaPathFromUrl } from './media'

type Entry = { url: string | null; expiresAt: number }
const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<string | null>>()

async function signPath(path: string): Promise<string | null> {
  const hit = cache.get(path)
  if (hit && hit.expiresAt > Date.now()) return hit.url
  const pending = inflight.get(path)
  if (pending) return pending

  const p = (async () => {
    const supabase = createClient()
    const { data, error } = await supabase.storage
      .from(WHATSAPP_MEDIA_BUCKET)
      .createSignedUrl(path, DISPLAY_MEDIA_URL_TTL_SECONDS)
    const url = error ? null : data?.signedUrl ?? null
    // Refresh a few minutes before expiry; remember failures briefly only.
    const ttlMs = url ? (DISPLAY_MEDIA_URL_TTL_SECONDS - 300) * 1000 : 60 * 1000
    cache.set(path, { url, expiresAt: Date.now() + ttlMs })
    return url
  })()
  inflight.set(path, p)
  try {
    return await p
  } finally {
    inflight.delete(path)
  }
}

/**
 * Resolves a stored media reference to a URL the browser can load.
 * Our bucket objects get a signed URL (RLS: own workspace only); anything else
 * is returned unchanged. `loading` is true while a signed URL is requested.
 */
export function useSignedMediaUrl(stored: string | null | undefined): { url: string | null; loading: boolean } {
  const path = mediaPathFromUrl(stored)
  const cached = path ? cache.get(path) : undefined
  const fresh = cached && cached.expiresAt > Date.now() ? cached.url : undefined
  // `key` records which path `url` was resolved for (null = not resolved yet).
  const [state, setState] = useState<{ key: string | null; url: string | null }>(() => ({
    key: path && fresh !== undefined ? path : null,
    url: path ? fresh ?? null : stored ?? null,
  }))

  useEffect(() => {
    let alive = true
    if (!path) {
      setState({ key: null, url: stored ?? null })
      return
    }
    signPath(path).then((url) => {
      if (alive) setState({ key: path, url })
    })
    return () => {
      alive = false
    }
  }, [path, stored])

  if (!path) return { url: stored ?? null, loading: false }
  const resolved = state.key === path ? state.url : fresh ?? null
  const done = state.key === path || fresh !== undefined
  return { url: resolved, loading: !done }
}
