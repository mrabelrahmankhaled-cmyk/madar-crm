import type { Metadata, Viewport } from 'next'
// Self-hosted IBM Plex Sans Arabic (Arabic + Latin glyphs). No external font
// request at build or run time.
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/500.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import './globals.css'
import { BRAND_NAME, BRAND_TAGLINE, BRAND_PRIMARY_HEX } from '@/lib/config/brand'

export const metadata: Metadata = {
  title: {
    template: `%s — ${BRAND_NAME}`,
    default:  BRAND_NAME,
  },
  description: BRAND_TAGLINE,
  applicationName: BRAND_NAME,
}

export const viewport: Viewport = {
  themeColor: BRAND_PRIMARY_HEX,
  colorScheme: 'light',
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body className="bg-canvas font-sans text-ink antialiased">
        {children}
      </body>
    </html>
  )
}
