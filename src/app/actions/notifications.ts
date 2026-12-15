'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export interface NotificationRecord {
  id: string
  user_id: string
  title: string
  message: string
  type: string
  link_url: string | null
  is_read: boolean
  created_at: string
}

export type NotificationActionResult<T = void> =
  | { success: true; data: T }
  | { success: false; error: string }

/**
 * Fetches the latest 20 notifications for the authenticated user.
 */
export async function getUserNotifications(): Promise<NotificationActionResult<NotificationRecord[]>> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { success: false, error: 'Unauthorized' }

  const { data, error } = await (supabase.from('notifications') as any)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) {
    console.error('[getUserNotifications]', error)
    return { success: false, error: 'Failed to fetch notifications' }
  }

  return { success: true, data: data as NotificationRecord[] }
}

/**
 * Marks a specific notification as read.
 */
export async function markAsRead(notificationId: string): Promise<NotificationActionResult> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { success: false, error: 'Unauthorized' }

  const { error } = await (supabase.from('notifications') as any)
    .update({ is_read: true })
    .eq('id', notificationId)

  if (error) {
    console.error('[markAsRead]', error)
    return { success: false, error: 'Failed to mark notification as read' }
  }

  return { success: true, data: undefined }
}

/**
 * Marks all notifications for the current user as read.
 */
export async function markAllAsRead(): Promise<NotificationActionResult> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { success: false, error: 'Unauthorized' }

  const { error } = await (supabase.from('notifications') as any)
    .update({ is_read: true })
    .eq('user_id', user.id)
    .eq('is_read', false)

  if (error) {
    console.error('[markAllAsRead]', error)
    return { success: false, error: 'Failed to mark all as read' }
  }

  return { success: true, data: undefined }
}

// createNotification moved to '@/lib/notifications/server' (server-only):
// as an export of this 'use server' file it was callable from the browser.
