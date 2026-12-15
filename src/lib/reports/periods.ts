import { APP_LOCALE, APP_TIME_ZONE, addDaysToKey, appDateKey, startOfDayInAppTz } from '@/lib/format/locale'

/** Named periods the manager assistant understands. Weeks start on Saturday. */
export const PERIODS = [
  'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days',
] as const
export type PeriodId = (typeof PERIODS)[number]

export const PERIOD_LABELS: Record<PeriodId, string> = {
  today: 'اليوم',
  yesterday: 'أمس',
  this_week: 'هذا الأسبوع',
  last_week: 'الأسبوع الماضي',
  this_month: 'هذا الشهر',
  last_month: 'الشهر الماضي',
  last_7_days: 'آخر 7 أيام',
  last_30_days: 'آخر 30 يوماً',
}

export interface ResolvedPeriod {
  id: PeriodId
  label: string
  /** inclusive start */
  from: Date
  /** exclusive end (capped at "now" for running periods) */
  to: Date
  /** human range, e.g. "15 ديسمبر 2026" or "13 – 15 ديسمبر 2026" */
  range: string
}

/** Day of week of a YYYY-MM-DD key: 0 = Sunday … 6 = Saturday. */
function weekday(key: string): number {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

function fmt(key: string) {
  return startOfDayInAppTz(key).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' })
}

export function resolvePeriod(id: PeriodId, now: Date = new Date()): ResolvedPeriod {
  const today = appDateKey(now)
  let startKey: string
  let endKey: string // exclusive
  switch (id) {
    case 'today': startKey = today; endKey = addDaysToKey(today, 1); break
    case 'yesterday': startKey = addDaysToKey(today, -1); endKey = today; break
    case 'this_week': {
      const back = (weekday(today) + 1) % 7 // days since Saturday
      startKey = addDaysToKey(today, -back); endKey = addDaysToKey(today, 1); break
    }
    case 'last_week': {
      const back = (weekday(today) + 1) % 7
      endKey = addDaysToKey(today, -back); startKey = addDaysToKey(endKey, -7); break
    }
    case 'this_month': startKey = `${today.slice(0, 7)}-01`; endKey = addDaysToKey(today, 1); break
    case 'last_month': {
      const [y, m] = today.split('-').map(Number)
      const prev = new Date(Date.UTC(y, m - 2, 1))
      startKey = prev.toISOString().slice(0, 10); endKey = `${today.slice(0, 7)}-01`; break
    }
    case 'last_7_days': startKey = addDaysToKey(today, -6); endKey = addDaysToKey(today, 1); break
    case 'last_30_days': startKey = addDaysToKey(today, -29); endKey = addDaysToKey(today, 1); break
  }
  const from = startOfDayInAppTz(startKey)
  const endBoundary = startOfDayInAppTz(endKey)
  const to = endBoundary > now ? now : endBoundary
  const lastDayKey = addDaysToKey(endKey, -1)
  const range = startKey === lastDayKey ? fmt(startKey) : `${fmt(startKey)} – ${fmt(lastDayKey)}`
  return { id, label: PERIOD_LABELS[id], from, to, range }
}
