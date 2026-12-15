'use client'

// Chart renderer for the /reports dashboard widgets. Loaded with next/dynamic
// from ReportsClient so recharts is not part of the page's first bundle.
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import type { ChartDataPoint } from '@/lib/reports/dashboard'

// Madar chart palette: primary first, then high-contrast hues readable on white
const COLORS = ['#059669', '#2563EB', '#D97706', '#DC2626', '#7C3AED', '#0891B2', '#DB2777']

// ─────────────────────────────────────────────────────────────────────────────
// Sub-Component: CustomTooltip
// ─────────────────────────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const filteredPayload = payload.filter((entry: any) => entry.value > 0)

    if (filteredPayload.length === 0) return null

    return (
      <div className="bg-canvas border border-line p-3 rounded-lg shadow-xl" style={{ direction: 'rtl' }}>
        <p className="text-ink font-semibold mb-2 text-sm">{label}</p>
        <div className="flex flex-col gap-1.5">
          {filteredPayload.map((entry: any, index: number) => (
            <div key={`item-${index}`} className="flex items-center gap-2 text-xs">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }}></span>
              <span style={{ color: entry.color }}>{entry.name}:</span>
              <span className="text-ink font-medium">{entry.value}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }
  return null
}

const renderCustomizedLabel = ({ percent, value }: any) => {
  if (percent < 0.05) return null
  return `${value} (${(percent * 100).toFixed(0)}%)`
}

export default function WidgetChart({ type, data, keys }: { type: string; data: ChartDataPoint[]; keys: string[] }) {
  const config = { type }
  return (
    <ResponsiveContainer width="100%" height={300}>
      {config.type === 'PIE' || config.type === 'DONUT' ? (
        <PieChart margin={{ top: 20, right: 30, bottom: 20, left: 30 }}>
          <Pie
            data={data}
            cx="50%" cy="50%"
            innerRadius={config.type === 'DONUT' ? 45 : 0}
            outerRadius={65}
            paddingAngle={data.length > 1 ? 5 : 0}
            dataKey={keys.length > 0 ? keys[0] : "y"}
            nameKey="x"
            label={renderCustomizedLabel}
            labelLine={false}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
        </PieChart>
      ) : config.type === 'LINE' ? (
        <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
          <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
          <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
          {keys.length > 0 ? (
            keys.map((k, i) => (
              <Line key={k} type="monotone" dataKey={k} name={k} stroke={COLORS[i % COLORS.length]} strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
            ))
          ) : (
            <Line type="monotone" dataKey="y" name="القيمة" stroke="#059669" strokeWidth={3} dot={{ fill: '#059669', r: 4 }} activeDot={{ r: 6 }} />
          )}
        </LineChart>
      ) : config.type === 'AREA' ? (
        <AreaChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
          <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
          <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
          {keys.length > 0 ? (
            keys.map((k, i) => (
              <Area key={k} type="monotone" dataKey={k} name={k} stackId="a" stroke={COLORS[i % COLORS.length]} fill={COLORS[i % COLORS.length]} fillOpacity={0.6} />
            ))
          ) : (
            <Area type="monotone" dataKey="y" name="القيمة" stroke="#2563EB" strokeWidth={2} fillOpacity={0.4} fill="#2563EB" />
          )}
        </AreaChart>
      ) : (
        <BarChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
          <XAxis dataKey="x" tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} />
          <YAxis tick={{ fill: '#52525B', fontSize: 12 }} axisLine={{ stroke: '#E4E4E7' }} tickLine={false} allowDecimals={false} />
          <Tooltip content={<CustomTooltip />} />
          {keys.length > 0 ? (
            keys.map((k, i) => (
              <Bar key={k} dataKey={k} name={k} stackId="a" fill={COLORS[i % COLORS.length]} />
            ))
          ) : (
            <Bar dataKey="y" name="القيمة" fill="#059669" radius={[4, 4, 0, 0]}>
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Bar>
          )}
        </BarChart>
      )}
    </ResponsiveContainer>
  )
}
