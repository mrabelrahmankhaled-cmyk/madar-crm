// Server-only helper. Deliberately NOT a 'use server' module: functions in
// 'use server' files are callable from the browser, and this one writes with
// the service role for any user of the workspace.
import { getTenantAdmin } from '@/lib/supabase/tenant'
import { safeInternalLink } from './links'

/**
 * Creates an in-app notification for a member of the caller's workspace.
 * The service-role client is locked to the caller's workspace, so the target
 * user must belong to it; the link is restricted to an internal path.
 */
export async function createNotification(
  userId: string,
  title: string,
  message: string,
  type: string,
  linkUrl?: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const { admin } = await getTenantAdmin()
  const supabase = admin as any

  const { error } = await supabase.from('notifications').insert({
    user_id: userId,
    title: String(title).slice(0, 200),
    message: String(message).slice(0, 1000),
    type,
    link_url: safeInternalLink(linkUrl),
  })

  if (error) {
    console.error('[createNotification]', error)
    return { success: false, error: 'Failed to create notification' }
  }
  return { success: true }
}
