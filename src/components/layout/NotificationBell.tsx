'use client'

import { safeInternalLink } from '@/lib/notifications/links'
import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, Check, ExternalLink } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  type NotificationRecord,
} from '@/app/actions/notifications'

interface NotificationBellProps {
  userId: string
}

export default function NotificationBell({ userId }: NotificationBellProps) {
  const router = useRouter()
  const [notifications, setNotifications] = useState<NotificationRecord[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // ── 1. Fetch initial notifications ──────────────────────────────────────────
  useEffect(() => {
    async function fetchInitial() {
      const result = await getUserNotifications()
      if (result.success) {
        setNotifications(result.data)
      }
    }
    fetchInitial()
  }, [])

  // ── 2. Realtime Subscription ────────────────────────────────────────────────
  useEffect(() => {
    if (!userId) return

    const supabase = createClient()
    const channel = supabase
      .channel(`notifications_channel_${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const newNotif = payload.new as NotificationRecord
          setNotifications((prev) => [newNotif, ...prev])
          // Optional: play a subtle sound if supported
          try {
            const audio = new Audio('/notification-sound.mp3') // assumes file exists or fails silently
            audio.play().catch(() => {})
          } catch {}
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId])

  // ── 3. Handle click outside to close ──────────────────────────────────────
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  // ── Handlers ────────────────────────────────────────────────────────────────
  const unreadCount = notifications.filter((n) => !n.is_read).length

  async function handleNotificationClick(notif: NotificationRecord) {
    if (!notif.is_read) {
      // Optimistic update
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      )
      await markAsRead(notif.id)
    }

    // Only internal paths: older rows may hold a link that was never validated.
    const target = safeInternalLink(notif.link_url)
    if (target) {
      setIsOpen(false)
      router.push(target)
    }
  }

  async function handleMarkAllAsRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    await markAllAsRead()
  }

  function formatTime(iso: string) {
    const diff = Date.now() - new Date(iso).getTime()
    const mins = Math.floor(diff / 60_000)
    if (mins < 1) return 'الآن'
    if (mins < 60) return `منذ ${mins} دقيقة`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `منذ ${hrs} ساعة`
    const days = Math.floor(hrs / 24)
    return `منذ ${days} يوم`
  }

  return (
    <div className="relative" ref={dropdownRef} dir="rtl">
      {/* Bell Button */}
      <button
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="الإشعارات"
        className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition hover:bg-zinc-100 hover:text-ink"
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white shadow-sm animate-pulse">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="fixed inset-x-4 top-16 z-50 overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-zinc-900/10 animate-slide-up sm:absolute sm:inset-auto sm:left-0 sm:top-full sm:mt-2 sm:w-80">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="text-sm font-bold text-ink">الإشعارات</h3>
            {unreadCount > 0 && (
              <button
                onClick={handleMarkAllAsRead}
                className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-soft"
              >
                <Check size={12} />
                تحديد الكل كمقروء
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Bell size={24} className="text-zinc-500" />
                <p className="text-sm font-medium text-muted">لا توجد إشعارات</p>
              </div>
            ) : (
              <div className="divide-y divide-line">
                {notifications.map((notif) => (
                  <button
                    key={notif.id}
                    onClick={() => handleNotificationClick(notif)}
                    className={`block w-full px-4 py-3 text-start transition ${
                      notif.is_read
                        ? 'hover:bg-zinc-100'
                        : 'bg-zinc-100 hover:bg-zinc-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {!notif.is_read && (
                            <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                          )}
                          <p className="truncate text-sm font-bold text-ink">
                            {notif.title}
                          </p>
                        </div>
                        <p className="mt-1 text-xs text-zinc-700 leading-relaxed line-clamp-2">
                          {notif.message}
                        </p>
                        <p className="mt-1.5 text-[10px] text-zinc-500">
                          {formatTime(notif.created_at)}
                        </p>
                      </div>
                      {safeInternalLink(notif.link_url) && (
                        <div className="mt-1 text-zinc-500">
                          <ExternalLink size={14} />
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
