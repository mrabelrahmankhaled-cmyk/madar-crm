'use client'

import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from 'recharts'
import {
  Users,
  DollarSign,
  Activity,
  MonitorPlay,
  TrendingUp,
  Phone,
  Clock,
  Briefcase,
  AlertCircle
} from 'lucide-react'
import { formatPhoneDisplay } from '@/lib/utils/phone'

// ─────────────────────────────────────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────────────────────────────────────

interface Metrics {
  totalLeads: number
  depositedLeads: number
  realAccounts: number
  demoAccounts: number
  interestedLeads: number
  followUpsCount: number
}

interface ChartData {
  name: string
  value: number
}

interface FollowUp {
  id: string
  lead_name: string
  unified_phone: string
  follow_up_date: string
  owner_name: string
}

interface DashboardChartsProps {
  metrics: Metrics
  leadsByStatus: ChartData[]
  leadsByRep: ChartData[]
  urgentFollowUps: FollowUp[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  Brand Colors for Charts
// ─────────────────────────────────────────────────────────────────────────────

const BRAND_COLORS = [
  '#059669', // Primary (emerald)
  '#2563EB', // Blue
  '#D97706', // Amber
  '#DC2626', // Red
  '#7C3AED', // Violet
  '#0891B2', // Cyan
  '#DB2777', // Pink
  '#4F46E5', // Indigo
]

// ─────────────────────────────────────────────────────────────────────────────
//  Component
// ─────────────────────────────────────────────────────────────────────────────

export default function DashboardCharts({
  metrics,
  leadsByStatus,
  leadsByRep,
  urgentFollowUps,
}: DashboardChartsProps) {
  return (
    <div className="min-h-screen bg-canvas pb-12">
      
      {/* Top gold accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[2px] bg-gradient-to-r from-primary-hover via-emerald-500 to-primary-hover"
      />

      <div className="relative z-10 mx-auto max-w-7xl px-6 py-8">
        
        {/* ── Header ────────────────────────────────────────────────────── */}
        <header className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/30">
            <Activity size={20} className="text-primary-ink" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink">التقارير ولوحة القيادة</h1>
            <p className="text-xs text-zinc-500">نظرة عامة تنفيذية</p>
          </div>
        </header>

        {/* ── Top Row (Metric Cards) ────────────────────────────────────── */}
        <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <MetricCard
            title="إجمالي العملاء"
            value={metrics.totalLeads}
            icon={<Users size={18} className="text-primary-ink" />}
            gradient="from-primary/10"
          />
          <MetricCard
            title="تم الإيداع"
            value={metrics.depositedLeads}
            icon={<DollarSign size={18} className="text-emerald-700" />}
            gradient="from-emerald-500/10"
          />
          <MetricCard
            title="حسابات حقيقية"
            value={metrics.realAccounts}
            icon={<Briefcase size={18} className="text-blue-700" />}
            gradient="from-blue-500/10"
          />
          <MetricCard
            title="حسابات تجريبية"
            value={metrics.demoAccounts}
            icon={<MonitorPlay size={18} className="text-violet-700" />}
            gradient="from-violet-500/10"
          />
          <MetricCard
            title="مهتمون"
            value={metrics.interestedLeads}
            icon={<TrendingUp size={18} className="text-teal-700" />}
            gradient="from-teal-500/10"
          />
          <MetricCard
            title="متابعات عاجلة"
            value={metrics.followUpsCount}
            icon={<Clock size={18} className="text-red-700" />}
            gradient="from-red-500/10"
          />
        </div>

        {/* ── Middle Row (Charts) ───────────────────────────────────────── */}
        <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          
          {/* Pie Chart: Leads by Status */}
          <div className="flex h-96 flex-col rounded-2xl border border-line bg-surface p-5">
            <h2 className="mb-4 text-sm font-bold uppercase tracking-widest text-primary-ink">
              العملاء حسب الحالة
            </h2>
            <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E4E4E7', color: '#18181B', boxShadow: '0 4px 12px rgba(24,24,27,0.08)', borderRadius: '12px' }}
                    itemStyle={{ color: '#18181B' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', color: '#52525B' }} />
                  <Pie
                    data={leadsByStatus}
                    cx="50%"
                    cy="50%"
                    innerRadius={70}
                    outerRadius={110}
                    paddingAngle={3}
                    dataKey="value"
                    stroke="none"
                  >
                    {leadsByStatus.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={BRAND_COLORS[index % BRAND_COLORS.length]} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Bar Chart: Leads by Sales Rep */}
          <div className="flex h-96 flex-col rounded-2xl border border-line bg-surface p-5">
            <h2 className="mb-4 text-sm font-bold uppercase tracking-widest text-primary-ink">
              العملاء حسب المندوب
            </h2>
            <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={leadsByRep} margin={{ top: 20, right: -20, left: 30, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                  <XAxis dataKey="name" stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: '#F4F4F5' }}
                    contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E4E4E7', color: '#18181B', boxShadow: '0 4px 12px rgba(24,24,27,0.08)', borderRadius: '12px' }}
                  />
                  <Bar dataKey="value" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={50}>
                    {leadsByRep.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={BRAND_COLORS[index % BRAND_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* ── Bottom Row (Actionable Table) ─────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-surface overflow-hidden">
          <div className="border-b border-line bg-canvas/40 px-6 py-5">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-red-700">
              <AlertCircle size={16} />
              متابعات عاجلة (اليوم وغداً)
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              قائمة بالعملاء المحتملين الذين يحتاجون إلى تواصل فوري.
            </p>
          </div>
          
          <div className="overflow-x-auto">
            {urgentFollowUps.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10 ring-1 ring-emerald-500/20">
                  <CheckCircle2 size={24} className="text-emerald-700" />
                </div>
                <p className="font-semibold text-ink">تم إنجاز كل شيء!</p>
                <p className="text-sm text-zinc-500">لا توجد متابعات عاجلة مجدولة لليوم أو غداً.</p>
              </div>
            ) : (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line bg-canvas/20">
                    <th className="px-6 py-3.5 text-start text-[11px] font-bold uppercase tracking-widest text-muted">التاريخ</th>
                    <th className="px-6 py-3.5 text-start text-[11px] font-bold uppercase tracking-widest text-muted">العميل</th>
                    <th className="px-6 py-3.5 text-start text-[11px] font-bold uppercase tracking-widest text-muted">الهاتف</th>
                    <th className="px-6 py-3.5 text-start text-[11px] font-bold uppercase tracking-widest text-muted">المالك</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {urgentFollowUps.map((lead) => {
                    const isToday = lead.follow_up_date === new Date().toISOString().slice(0, 10)
                    return (
                      <tr key={lead.id} className="transition-colors hover:bg-zinc-50">
                        <td className="px-6 py-3.5">
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isToday ? 'bg-red-500/15 text-red-700' : 'bg-amber-500/15 text-amber-700'
                          }`}>
                            <Clock size={10} />
                            {isToday ? 'اليوم' : 'غداً'}
                          </span>
                        </td>
                        <td className="px-6 py-3.5 font-medium text-ink">
                          {lead.lead_name}
                        </td>
                        <td className="px-6 py-3.5">
                          <a
                            href={`tel:${formatPhoneDisplay(lead.unified_phone).replace(/[^\d+]/g, '')}`}
                            className="flex items-center gap-1.5 font-mono text-xs text-blue-700 transition hover:text-blue-700"
                          >
                            <Phone size={12} />
                            {formatPhoneDisplay(lead.unified_phone)}
                          </a>
                        </td>
                        <td className="px-6 py-3.5 text-muted">
                          {lead.owner_name}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
//  Metric Card Subcomponent
// ─────────────────────────────────────────────────────────────────────────────

function MetricCard({
  title,
  value,
  icon,
  gradient,
}: {
  title: string
  value: number
  icon: React.ReactNode
  gradient: string
}) {
  return (
    <div className={`rounded-2xl border border-line bg-gradient-to-br ${gradient} to-transparent p-5`}>
      <div className="mb-3 flex items-center gap-2">
        {icon}
        <span className="text-xs font-semibold text-muted">{title}</span>
      </div>
      <p className="text-3xl font-bold text-ink">{value.toLocaleString('en-US')}</p>
    </div>
  )
}

// This needs to be exported because of the icon used below
import { CheckCircle2 } from 'lucide-react'
