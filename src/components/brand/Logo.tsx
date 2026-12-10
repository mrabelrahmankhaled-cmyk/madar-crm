import { BRAND_NAME } from '@/lib/config/brand'

/**
 * Madar mark: an orbit ring with a centre point and a satellite on the orbit.
 * Pure SVG, colour from the primary token (currentColor) so it works on
 * light surfaces and on the dark platform console.
 */
export function LogoMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-primary ${className}`}
    >
      <ellipse cx="16" cy="16" rx="13" ry="8" transform="rotate(-30 16 16)" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="16" cy="16" r="4" fill="currentColor" />
      <circle cx="26.2" cy="9.6" r="2.6" fill="currentColor" stroke="white" strokeWidth="1.2" />
    </svg>
  )
}

type LogoProps = {
  size?: 'sm' | 'md' | 'lg'
  /** 'light' = dark text (default); 'dark' = white text for the dark console */
  tone?: 'light' | 'dark'
  subtitle?: string
  className?: string
}

const SIZES = {
  sm: { mark: 26, text: 'text-base', sub: 'text-[10px]' },
  md: { mark: 32, text: 'text-lg', sub: 'text-[11px]' },
  lg: { mark: 48, text: 'text-2xl', sub: 'text-xs' },
} as const

/** Logo mark + product name (from NEXT_PUBLIC_BRAND_NAME, default "مدار"). */
export default function Logo({ size = 'md', tone = 'light', subtitle, className = '' }: LogoProps) {
  const s = SIZES[size]
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark size={s.mark} />
      <div className="min-w-0 leading-tight">
        <p className={`truncate font-bold ${s.text} ${tone === 'dark' ? 'text-white' : 'text-ink'}`}>{BRAND_NAME}</p>
        {subtitle && (
          <p className={`truncate ${s.sub} ${tone === 'dark' ? 'text-zinc-400' : 'text-muted'}`}>{subtitle}</p>
        )}
      </div>
    </div>
  )
}
