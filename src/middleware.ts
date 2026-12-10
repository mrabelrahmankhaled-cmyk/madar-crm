import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image  (image optimisation files)
     * - _next/data   (Next.js client-side data fetching — JSON)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     * - api/         (API routes handle their own auth)
     * - Files with common static asset extensions
     */
    '/((?!_next/static|_next/image|_next/data|favicon.ico|sitemap.xml|robots.txt|api(?:/.*|$)|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf|eot|otf|css|js|map|mp3|ogg|mp4)$).*)',
  ],
}
