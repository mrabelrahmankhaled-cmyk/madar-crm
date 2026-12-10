'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { X, Smartphone, Wifi, Loader2, RefreshCw, AlertTriangle } from 'lucide-react'
import type { PhoneAccount } from './WhatsAppNumbersClient'

// ─── Configuration ────────────────────────────────────────────────────────────

const WA_SERVICE_URL = process.env.NEXT_PUBLIC_WA_SERVICE_URL ?? 'http://localhost:3001'

// ─── Types ────────────────────────────────────────────────────────────────────

type ScanState =
  | 'connecting'   // SSE stream being established
  | 'waiting_qr'   // Stream open, waiting for first QR from backend
  | 'qr_ready'     // QR code received and displayed
  | 'connected'    // QR scanned successfully — session is live
  | 'error'        // Stream failed or timed out

interface Props {
  account: PhoneAccount | null  // null = modal closed
  onClose: () => void
}

// ─── QR Scanner Modal ─────────────────────────────────────────────────────────

export default function QrScannerModal({ account, onClose }: Props) {
  const [scanState, setScanState] = useState<ScanState>('connecting')
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Refs so that event handlers inside the effect closure always see current values
  const eventSourceRef = useRef<EventSource | null>(null)
  const isOpenRef = useRef(false)

  // ── Open / close SSE connection when account changes ──────────────────────
  const openSseStream = useCallback((phoneAccountId: string) => {
    // Close any existing connection first
    if (eventSourceRef.current) {
      eventSourceRef.current.close()
      eventSourceRef.current = null
    }

    setScanState('connecting')
    setQrDataUrl(null)
    setErrorMessage(null)

    const url = `${WA_SERVICE_URL}/api/whatsapp/qr?phone_account_id=${phoneAccountId}`
    const es = new EventSource(url)
    eventSourceRef.current = es

    // ── SSE event: stream opened ───────────────────────────────────────────
    es.onopen = () => {
      if (isOpenRef.current) {
        setScanState('waiting_qr')
      }
    }

    // ── SSE event: new QR code received ────────────────────────────────────
    es.addEventListener('qr', (event: MessageEvent) => {
      if (!isOpenRef.current) return
      try {
        const payload = JSON.parse(event.data) as { qr_base64: string }
        setQrDataUrl(payload.qr_base64)
        setScanState('qr_ready')
      } catch {
        setErrorMessage('تعذّر قراءة رمز QR من الخادم.')
        setScanState('error')
      }
    })

    // ── SSE event: QR scanned → session connected ──────────────────────────
    es.addEventListener('connected', () => {
      if (!isOpenRef.current) return
      setScanState('connected')
      es.close()
      eventSourceRef.current = null

      // Auto-close the modal after a short success pause so the user
      // sees the success state before it disappears.
      setTimeout(() => {
        if (isOpenRef.current) onClose()
      }, 2500)
    })

    // ── SSE error: network failure or backend down ─────────────────────────
    es.onerror = () => {
      if (!isOpenRef.current) return
      es.close()
      eventSourceRef.current = null
      setErrorMessage(
        'تعذّر الاتصال بخدمة واتساب. تأكد من أن الخادم يعمل على المنفذ 3001.',
      )
      setScanState('error')
    }
  }, [onClose])

  // ── Lifecycle: open SSE on mount, close on unmount ────────────────────────
  useEffect(() => {
    if (!account) return

    isOpenRef.current = true
    openSseStream(account.id)

    return () => {
      isOpenRef.current = false
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
        eventSourceRef.current = null
      }
    }
  }, [account?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Retry: reopen the SSE stream ─────────────────────────────────────────
  const handleRetry = () => {
    if (account) openSseStream(account.id)
  }

  // ── Don't render if no account is selected (modal closed) ────────────────
  if (!account) return null

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-canvas/80 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal panel */}
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 p-4">
        <div
          className="flex flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl"
          dir="rtl"
        >
          {/* ── Header ────────────────────────────────────────────────────── */}
          <div className="flex shrink-0 items-center justify-between border-b border-line bg-surface/50 px-6 py-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-ink">
                <Smartphone size={17} className="text-amber-700" />
                ربط جهاز واتساب
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">{account.display_name}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-muted transition hover:bg-zinc-50 hover:text-ink"
            >
              <X size={20} />
            </button>
          </div>

          {/* ── Body ──────────────────────────────────────────────────────── */}
          <div className="flex flex-col items-center gap-6 p-6">

            {/* ── State: connecting / waiting_qr → spinner ──────────────── */}
            {(scanState === 'connecting' || scanState === 'waiting_qr') && (
              <div className="flex flex-col items-center gap-4 py-8">
                <div className="relative">
                  <div className="h-16 w-16 rounded-2xl border border-line bg-surface" />
                  <Loader2
                    size={28}
                    className="absolute inset-0 m-auto animate-spin text-primary-ink"
                  />
                </div>
                <div className="text-center">
                  <p className="font-semibold text-ink">
                    {scanState === 'connecting' ? 'جارٍ الاتصال...' : 'جارٍ توليد رمز QR...'}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    يتصل النظام بخدمة واتساب، يرجى الانتظار
                  </p>
                </div>
              </div>
            )}

            {/* ── State: qr_ready → show QR image ──────────────────────── */}
            {scanState === 'qr_ready' && qrDataUrl && (
              <div className="flex flex-col items-center gap-4">
                {/* QR frame */}
                <div className="relative rounded-2xl border-2 border-primary-border bg-white p-3 shadow-sm">
                  {/* Corner accents */}
                  <div className="pointer-events-none absolute inset-0 rounded-2xl">
                    <div className="absolute left-0 top-0 h-6 w-6 rounded-tl-2xl border-l-2 border-t-2 border-primary" />
                    <div className="absolute right-0 top-0 h-6 w-6 rounded-tr-2xl border-r-2 border-t-2 border-primary" />
                    <div className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-2xl border-b-2 border-l-2 border-primary" />
                    <div className="absolute bottom-0 right-0 h-6 w-6 rounded-br-2xl border-b-2 border-r-2 border-primary" />
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt="رمز QR لربط الجهاز"
                    width={260}
                    height={260}
                    className="block rounded-lg"
                  />
                </div>

                {/* Instructions */}
                <div className="w-full space-y-2 rounded-xl border border-line bg-surface p-4">
                  <p className="text-center text-xs font-semibold text-zinc-700">
                    كيفية المسح:
                  </p>
                  {[
                    'افتح تطبيق واتساب بيزنس على هاتفك',
                    'اذهب إلى الإعدادات ← الأجهزة المرتبطة',
                    'اضغط «ربط جهاز» ووجّه الكاميرا نحو الكود',
                  ].map((step, i) => (
                    <div key={i} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary-ink">
                        {i + 1}
                      </span>
                      <p className="text-xs leading-relaxed text-muted">{step}</p>
                    </div>
                  ))}
                </div>

                {/* QR refresh note */}
                <p className="text-center text-xs text-zinc-500">
                  ينتهي صلاحية الكود خلال ~60 ثانية. سيتم تحديثه تلقائياً.
                </p>
              </div>
            )}

            {/* ── State: connected → success screen ────────────────────── */}
            {scanState === 'connected' && (
              <div className="flex flex-col items-center gap-4 py-6">
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/15 ring-2 ring-emerald-500/30">
                  <Wifi size={36} className="text-emerald-700" />
                </div>
                <div className="text-center">
                  <p className="text-lg font-bold text-emerald-700">تم الربط بنجاح! ✓</p>
                  <p className="mt-1 text-sm text-muted">
                    تم ربط{' '}
                    <span className="font-semibold text-ink">{account.display_name}</span>{' '}
                    بنظام المراقبة
                  </p>
                  <p className="mt-2 text-xs text-zinc-500">
                    سيتم إغلاق هذه النافذة تلقائياً...
                  </p>
                </div>
              </div>
            )}

            {/* ── State: error → error screen with retry ────────────────── */}
            {scanState === 'error' && (
              <div className="flex flex-col items-center gap-4 py-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-500/15 ring-1 ring-red-500/20">
                  <AlertTriangle size={28} className="text-red-700" />
                </div>
                <div className="text-center">
                  <p className="font-bold text-red-700">فشل الاتصال</p>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    {errorMessage ?? 'حدث خطأ غير متوقع.'}
                  </p>
                </div>
                <button
                  onClick={handleRetry}
                  className="flex items-center gap-2 rounded-xl bg-surface px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-line transition hover:bg-zinc-100"
                >
                  <RefreshCw size={15} />
                  إعادة المحاولة
                </button>
              </div>
            )}
          </div>

          {/* ── Footer ────────────────────────────────────────────────────── */}
          <div className="shrink-0 border-t border-line px-6 py-4">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <div
                className={`h-1.5 w-1.5 rounded-full ${
                  scanState === 'connected'
                    ? 'bg-emerald-400'
                    : scanState === 'error'
                      ? 'bg-red-400'
                      : 'animate-pulse bg-amber-400'
                }`}
              />
              <span dir="ltr" className="font-mono">
                {account.phone_number}
              </span>
              <span className="mx-1 text-zinc-400">·</span>
              <span>
                {scanState === 'connecting' && 'يتصل بالخادم...'}
                {scanState === 'waiting_qr' && 'ينتظر QR...'}
                {scanState === 'qr_ready' && 'بانتظار المسح'}
                {scanState === 'connected' && 'متصل'}
                {scanState === 'error' && 'خطأ في الاتصال'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
