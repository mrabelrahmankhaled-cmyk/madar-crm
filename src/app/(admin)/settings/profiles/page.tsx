import { Shield, Database, Users, User, Info } from 'lucide-react'

export const metadata = {
  title: 'ملفات التعريف',
  description: 'دليل أدوار وصلاحيات النظام الثابتة.',
}

// ─────────────────────────────────────────────────────────────────────────────
// Static Profiles Data
// ─────────────────────────────────────────────────────────────────────────────
const SYSTEM_PROFILES = [
  {
    id: 'ADMIN',
    name: 'مدير النظام (ADMIN)',
    description: 'يمتلك صلاحيات مطلقة للوصول إلى كافة إعدادات النظام، بيانات المستخدمين، والعملاء. يمكنه التعديل، الحذف النهائي، والنسخ الاحتياطي.',
    icon: Shield,
    color: 'text-primary-ink',
    bg: 'bg-primary-soft',
    border: 'border-primary-border',
    ring: 'ring-primary/20'
  },
  {
    id: 'DATA_MANAGER',
    name: 'مدير البيانات (DATA_MANAGER)',
    description: 'مسؤول عن استيراد وتصدير البيانات وإدارة قاعدة بيانات العملاء. يمكنه التأكد من جودة البيانات وتوزيعها.',
    icon: Database,
    color: 'text-indigo-700',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/30',
    ring: 'ring-indigo-500/20'
  },
  {
    id: 'SALES_SUPERVISOR',
    name: 'مشرف المبيعات (SALES_SUPERVISOR)',
    description: 'يمكنه رؤية وإدارة عملائه بالإضافة إلى كافة عملاء فريق المبيعات التابع له. يمكنه متابعة أداء الفريق.',
    icon: Users,
    color: 'text-emerald-700',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/30',
    ring: 'ring-emerald-500/20'
  },
  {
    id: 'SALES_REP',
    name: 'موظف المبيعات (SALES_REP)',
    description: 'صلاحيات محدودة تقتصر على إدارة ومتابعة العملاء المخصصين له فقط، لتسجيل الملاحظات وحالات الاتصال.',
    icon: User,
    color: 'text-sky-700',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/30',
    ring: 'ring-sky-500/20'
  }
]

export default function ProfilesPage() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft ring-1 ring-primary/20">
            <Shield size={24} className="text-primary-ink" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink">ملفات التعريف (Profiles)</h1>
            <p className="text-sm text-muted">
              دليل أدوار وصلاحيات النظام المبنية على هيكلية RBAC.
            </p>
          </div>
        </div>
      </header>

      {/* ── Informational Banner ──────────────────────────────────────────── */}
      <div className="mb-8 flex items-start gap-4 rounded-2xl border border-line bg-surface/80 p-5 shadow-lg">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
          <Info size={20} className="text-primary-ink" />
        </div>
        <div>
          <h2 className="text-base font-bold text-ink mb-1">ملفات تعريف ثابتة لحماية فائقة</h2>
          <p className="text-sm leading-relaxed text-zinc-700">
            يتم تعيين ملفات التعريف للمستخدمين من خلال شاشة <strong>إدارة المستخدمين</strong>. هذه الملفات ثابتة (Static) ومبرمجة في قلب قاعدة البيانات (Row Level Security) لضمان أقصى درجات الأمان وحماية البيانات ومنع التلاعب بالصلاحيات.
          </p>
        </div>
      </div>

      {/* ── Profiles Grid ─────────────────────────────────────────────────── */}
      <div className="grid gap-6 md:grid-cols-2">
        {SYSTEM_PROFILES.map((profile) => {
          const Icon = profile.icon
          return (
            <div 
              key={profile.id}
              className={`group relative flex flex-col gap-4 rounded-2xl border ${profile.border} bg-surface p-6 shadow-xl transition-all hover:bg-zinc-100`}
            >
              <div className="flex items-center gap-4">
                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${profile.bg} ring-1 ${profile.ring} transition-transform group-hover:scale-110`}>
                  <Icon size={24} className={profile.color} strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-ink">{profile.name}</h3>
                  <code className="mt-1 block w-max rounded-md bg-canvas px-2 py-0.5 text-[11px] font-mono tracking-widest text-muted">
                    {profile.id}
                  </code>
                </div>
              </div>
              
              <div className="mt-2 text-sm leading-relaxed text-muted">
                {profile.description}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
