import type { Config } from 'tailwindcss'

/**
 * Madar design tokens. Values live in src/app/globals.css as CSS variables
 * (RGB channels) so opacity modifiers work: bg-primary/15, border-line/60 …
 * Never hard-code brand hex values in components; use these names.
 */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: token('primary'),        // #059669 buttons, active states, logo
          hover:   token('primary-hover'),  // #047857
          ink:     token('primary-ink'),    // #047857 primary-colored TEXT (AA contrast on white)
          soft:    token('primary-soft'),   // #ECFDF5 tinted backgrounds
          border:  token('primary-border'), // #A7F3D0
          solid:   token('primary-solid'),  // #047857 buttons/badges with WHITE text (AA)
          'solid-hover': token('primary-solid-hover'), // #065F46
        },
        canvas:  token('canvas'),   // #F8FAFC page background
        surface: token('surface'),  // #FFFFFF cards, modals, sidebar
        subtle:  token('subtle'),   // #F4F4F5 table headers, hover rows
        line:    token('line'),     // #E4E4E7 borders & dividers
        ink:     token('ink'),      // #18181B primary text
        muted:   token('muted'),    // #52525B secondary text
        success: token('success'),  // #059669
        warning: token('warning'),  // #D97706 warnings only, never brand
        danger:  token('danger'),   // #DC2626
        console: token('console'),  // #18181B dark chrome of the platform console (/super-admin)
      },
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', 'system-ui', '-apple-system', '"Segoe UI"', 'Tahoma', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(24, 24, 27, 0.04), 0 1px 3px rgba(24, 24, 27, 0.06)',
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.25s ease-out',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to:   { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}

export default config
