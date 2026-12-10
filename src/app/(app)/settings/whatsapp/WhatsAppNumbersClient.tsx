'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  MessageSquare,
  Plus,
  Wifi,
  WifiOff,
  Clock,
  AlertTriangle,
  RefreshCw,
  Smartphone,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import AddPhoneAccountModal from './AddPhoneAccountModal'
import QrScannerModal from './QrScannerModal'

// ─── Types ────────────────────────────────────────────────────────────────────

export type PhoneAccountStatus = 'active' | 'pending' | 'inactive' | 'suspended'

export interface PhoneAccount {
  id: string
  phone_number: string
  display_name: string
  department: string | null
  status: PhoneAccountStatus
  last_synced_at: string | null
  created_at: string
}

interface Props {
  initialAccounts: PhoneAccount[]
}

// ─── Status Badge ─────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<
  PhoneAccountStatus,
  { label: string; dot: string; badge: string; icon: React.ElementType }
> = {
  active: {
    label: 'متصل',
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20',
    icon: Wifi,
  },
  pending: {
    label: 'في الانتظار',
    dot: 'bg-amber-400 animate-pulse',
    badge: 'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20',
    icon: Clock,
  },
  inactive: {
    label: 'غير نشط',
    dot: 'bg-zinc-400',
    badge: 'bg-zinc-500/10 text-muted ring-1 ring-zinc-500/20',
    icon: WifiOff,
  },
  suspended: {
    label: 'موقوف',
    dot: 'bg-red-400',
    badge: 'bg-red-500/10 text-red-700 ring-1 ring-red-500/20',
    icon: AlertTriangle,
  },
}

function StatusBadge({ status }: { status: PhoneAccountStatus }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.inactive
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${config.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      {config.label}
    </span>
  )
}

// ─── Format timestamp helper ──────────────────────────────────────────────────

function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'الآن'
  if (mins < 60) return `منذ ${mins} دقيقة`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `منذ ${hrs} ساعة`
  return `منذ ${Math.floor(hrs / 24)} يوم`
}

// ─── Stats Card ───────────────────────────────────────────────────────────────

function StatsCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string
  value: number
  icon: React.ElementType
  color: string
}) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-5">
      <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${color}`}>
        <Icon size={20} />
      </div>
      <div>
        <div className="text-2xl font-bold text-ink">{value}</div>
        <div className="text-xs text-muted">{label}</div>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function WhatsAppNumbersClient({ initialAccounts }: Props) {
  const [accounts, setAccounts] = useState<PhoneAccount[]>(initialAccounts)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [scanningAccount, setScanningAccount] = useState<PhoneAccount | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const supabase = createClient()

  // ── Stats ──────────────────────────────────────────────────────────────────
  const stats = {
    total: accounts.length,
    active: accounts.filter((a) => a.status === 'active').length,
    pending: accounts.filter((a) => a.status === 'pending').length,
    inactive: accounts.filter(
      (a) => a.status === 'inactive' || a.status === 'suspended',
    ).length,
  }

  // ── Supabase Realtime subscription ────────────────────────────────────────
  // Listens for any UPDATE on phone_accounts (e.g. status: pending → active
  // after QR scan) and reflects the change immediately in the UI.
  useEffect(() => {
    const channel = (supabase as any)
      .channel('phone-accounts-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'phone_accounts',
          // Only listen to non-deleted accounts
          filter: 'is_deleted=eq.false',
        },
        (payload: { eventType: string; new: PhoneAccount; old: { id: string } }) => {
          if (payload.eventType === 'INSERT') {
            setAccounts((prev) => [payload.new, ...prev])
          } else if (payload.eventType === 'UPDATE') {
            setAccounts((prev) =>
              prev.map((a) => (a.id === payload.new.id ? payload.new : a)),
            )
            // If the account that's being scanned just became active → close QR modal
            setScanningAccount((current) => {
              if (current?.id === payload.new.id && payload.new.status === 'active') {
                return null // Close QR modal
              }
              return current
            })
          } else if (payload.eventType === 'DELETE') {
            setAccounts((prev) => prev.filter((a) => a.id !== payload.old.id))
          }
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Manual refresh ────────────────────────────────────────────────────────
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true)
    const { data } = await (supabase as any)
      .from('phone_accounts')
      .select('id, phone_number, display_name, department, status, last_synced_at, created_at')
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })

    if (data) setAccounts(data)
    setIsRefreshing(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Account added callback ────────────────────────────────────────────────
  const handleAccountAdded = (newAccount: PhoneAccount) => {
    setAccounts((prev) => [newAccount, ...prev])
    setIsAddModalOpen(false)
  }

  return (
    <div className="min-h-screen bg-canvas p-6 sm:p-8" dir="rtl">
      <div className="mx-auto max-w-6xl">
        {/* ── Page Header ──────────────────────────────────────────────────── */}
        <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/30">
              <MessageSquare size={22} className="text-emerald-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">إدارة أرقام واتساب</h1>
              <p className="text-sm text-muted">
                ربط وإدارة أرقام واتساب بيزنس المخصصة للشركة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              title="تحديث القائمة"
              className="flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
              تحديث
            </button>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-primary-solid px-5 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-primary-solid-hover"
            >
              <Plus size={18} />
              إضافة رقم جديد
            </button>
          </div>
        </header>

        {/* ── Stats Row ──────────────────────────────────────────────────────── */}
        <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatsCard
            label="إجمالي الأرقام"
            value={stats.total}
            icon={Smartphone}
            color="bg-blue-500/15 text-blue-700"
          />
          <StatsCard
            label="متصل"
            value={stats.active}
            icon={Wifi}
            color="bg-emerald-500/15 text-emerald-700"
          />
          <StatsCard
            label="في الانتظار"
            value={stats.pending}
            icon={Clock}
            color="bg-amber-500/15 text-amber-700"
          />
          <StatsCard
            label="غير نشط"
            value={stats.inactive}
            icon={WifiOff}
            color="bg-zinc-500/15 text-muted"
          />
        </div>

        {/* ── Table ─────────────────────────────────────────────────────────── */}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-zinc-700">
              <thead className="border-b border-line bg-canvas/60 text-xs font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-6 py-4 text-start">الرقم / الاسم</th>
                  <th className="px-6 py-4 text-start">القسم</th>
                  <th className="px-6 py-4 text-center">الحالة</th>
                  <th className="px-6 py-4 text-center">آخر مزامنة</th>
                  <th className="px-6 py-4 text-center">الإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {accounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-16 text-center">
                      <div className="flex flex-col items-center gap-3 text-zinc-500">
                        <MessageSquare size={32} className="opacity-30" />
                        <p className="text-sm">لا توجد أرقام واتساب مضافة بعد.</p>
                        <button
                          onClick={() => setIsAddModalOpen(true)}
                          className="mt-1 rounded-xl bg-primary-soft px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-soft"
                        >
                          إضافة أول رقم
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  accounts.map((account) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      onConnect={() => setScanningAccount(account)}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Modals ──────────────────────────────────────────────────────────── */}
      <AddPhoneAccountModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={handleAccountAdded}
      />

      <QrScannerModal
        account={scanningAccount}
        onClose={() => setScanningAccount(null)}
      />
    </div>
  )
}

// ─── Account Table Row (extracted for readability) ────────────────────────────

function AccountRow({
  account,
  onConnect,
}: {
  account: PhoneAccount
  onConnect: () => void
}) {
  const isPending = account.status === 'pending'
  const isActive = account.status === 'active'

  return (
    <tr className="group transition-colors hover:bg-zinc-50">
      {/* Phone / Display name */}
      <td className="px-6 py-4">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ring-1 ${
              isActive
                ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/25'
                : isPending
                  ? 'bg-amber-500/15 text-amber-700 ring-amber-500/25'
                  : 'bg-zinc-500/15 text-muted ring-zinc-500/20'
            }`}
          >
            <Smartphone size={18} />
          </div>
          <div>
            <div className="font-semibold text-ink">{account.display_name}</div>
            <div className="mt-0.5 font-mono text-xs text-zinc-500" dir="ltr">
              {account.phone_number}
            </div>
          </div>
        </div>
      </td>

      {/* Department */}
      <td className="px-6 py-4">
        {account.department ? (
          <span className="rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
            {account.department}
          </span>
        ) : (
          <span className="text-xs text-zinc-500">—</span>
        )}
      </td>

      {/* Status badge */}
      <td className="px-6 py-4 text-center">
        <StatusBadge status={account.status} />
      </td>

      {/* Last synced */}
      <td className="px-6 py-4 text-center text-xs text-zinc-500">
        {formatRelativeTime(account.last_synced_at)}
      </td>

      {/* Action */}
      <td className="px-6 py-4 text-center">
        {isPending && (
          <button
            onClick={onConnect}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-4 py-2 text-xs font-bold text-amber-700 ring-1 ring-amber-500/20 transition hover:bg-amber-500/20 hover:ring-amber-500/40"
          >
            <Smartphone size={13} />
            ربط الجهاز
          </button>
        )}
        {isActive && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Wifi size={13} />
            مرتبط
          </span>
        )}
        {!isPending && !isActive && (
          <span className="text-xs text-zinc-500">—</span>
        )}
      </td>
    </tr>
  )
}
