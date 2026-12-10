-- =================================================================================
-- 0011_create_notifications_table.sql
-- Creates the notifications table for the Real-time Notifications System.
-- =================================================================================

-- ---------------------------------------------------------------------------
-- 1. Create the table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID          NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title       VARCHAR(255)  NOT NULL,
    message     TEXT          NOT NULL,
    type        VARCHAR(50)   NOT NULL, -- 'ASSIGNMENT', 'SYSTEM', 'REMINDER', etc.
    link_url    VARCHAR(500),
    is_read     BOOLEAN       NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  public.notifications IS 'System and user notifications, wired to Supabase Realtime.';
COMMENT ON COLUMN public.notifications.user_id IS 'The profile this notification belongs to.';

-- ---------------------------------------------------------------------------
-- 2. Performance indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread  ON public.notifications (user_id) WHERE is_read = false;

-- ---------------------------------------------------------------------------
-- 3. Enable RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. RLS Policies
--    SELECT/UPDATE: Users can only see and mark as read their own notifications.
-- ---------------------------------------------------------------------------

CREATE POLICY "notifications_select"
    ON public.notifications FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY "notifications_update"
    ON public.notifications FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
GRANT SELECT, UPDATE ON public.notifications TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Enable Realtime
-- ---------------------------------------------------------------------------
-- Add notifications to the realtime publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;

-- =================================================================================
-- END OF MIGRATION
-- =================================================================================
