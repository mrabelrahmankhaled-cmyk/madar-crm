import { MetadataRoute } from 'next'
import { BRAND_NAME, BRAND_TAGLINE, BRAND_PRIMARY_HEX } from '@/lib/config/brand'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND_NAME,
    short_name: BRAND_NAME,
    description: BRAND_TAGLINE,
    start_url: '/',
    display: 'standalone',
    background_color: '#F8FAFC',
    theme_color: BRAND_PRIMARY_HEX,
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  }
}
