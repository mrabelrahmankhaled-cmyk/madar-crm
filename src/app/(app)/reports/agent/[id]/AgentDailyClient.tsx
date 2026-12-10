'use client'

import { ArrowRight, Activity, Phone, Edit, UserPlus, Trash } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/format/locale'

interface Interaction {
  id: string
  type: string
  lead_id: string
  lead_name: string
  unified_phone: string
  lead_status: string | null
  timestamp: string
  action: string
  details: string
}

interface AgentDailyClientProps {
  agentName: string
  agentId: string
  interactions: Interaction[]
}

export default function AgentDailyClient({ agentName, agentId, interactions }: AgentDailyClientProps) {
  const router = useRouter()

  const getActionIcon = (type: string, action: string) => {
    if (type === 'call') return <Phone size={16} className="text-blue-700" />
    if (action.includes('إنشاء')) return <UserPlus size={16} className="text-emerald-700" />
    if (action.includes('حذف')) return <Trash size={16} className="text-red-700" />
    return <Edit size={16} className="text-primary-ink" />
  }

  return (
    <div className="min-h-screen bg-canvas pb-12">
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.back()}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-muted shadow-xl ring-1 ring-line transition-all hover:bg-zinc-100 hover:text-ink"
            >
              <ArrowRight size={20} />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-ink">تفاصيل تفاعلات الموظف اليوم</h1>
              <p className="mt-1 text-sm text-muted">
                سجل النشاطات التي قام بها: <span className="font-bold text-primary-ink">{agentName}</span>
              </p>
            </div>
          </div>
        </div>

        {/* ── Interactions Table ─────────────────────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-xl overflow-hidden">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-primary-ink">
              <Activity size={16} />
            </div>
            <h2 className="text-lg font-bold text-ink">النشاطات والتفاعلات (اليوم)</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm text-start" dir="rtl">
              <thead>
                <tr className="border-b border-line bg-canvas/40">
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">الوقت</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">اسم العميل</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">رقم الهاتف</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">الإجراء</th>
                  <th className="px-6 py-4 text-start font-bold uppercase tracking-widest text-muted">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {interactions.length > 0 ? (
                  interactions.map((interaction) => (
                    <tr 
                      key={interaction.id} 
                      className="transition-colors hover:bg-zinc-50 cursor-pointer"
                      onClick={() => router.push(`/leads/${interaction.lead_id}`)}
                    >
                      <td className="px-6 py-4 font-mono text-muted whitespace-nowrap">
                        {new Date(interaction.timestamp).toLocaleTimeString(APP_LOCALE, { timeZone: APP_TIME_ZONE, 
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>
                      <td className="px-6 py-4 font-bold text-ink whitespace-nowrap">{interaction.lead_name}</td>
                      <td className="px-6 py-4 font-mono text-zinc-700 whitespace-nowrap" dir="ltr" style={{ textAlign: 'right' }}>{interaction.unified_phone}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas ring-1 ring-line">
                            {getActionIcon(interaction.type, interaction.action)}
                          </div>
                          <span className="font-medium text-ink">
                            {interaction.action}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-muted max-w-md truncate">
                        {interaction.details}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-zinc-500">
                      لم يقم هذا الموظف بأي نشاط مسجل اليوم.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  )
}
