-- =================================================================================
-- 0009_create_lead_tasks_table.sql
-- Creates the lead_tasks table for the "Tasks & Follow-ups" (المهام والمتابعة)
-- feature attached to individual leads.
-- =================================================================================

-- ---------------------------------------------------------------------------
-- 1. Create the table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_tasks (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Owning lead — cascade delete so tasks die with the lead
    lead_id      UUID        NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,

    -- Who created / owns this task (enforced by RLS)
    owner_id     UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

    -- Task body
    title        VARCHAR(500) NOT NULL,

    -- When this task is due (date + time, timezone-aware)
    due_date     TIMESTAMPTZ  NOT NULL,

    -- Completion flag
    is_completed BOOLEAN      NOT NULL DEFAULT FALSE,

    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  public.lead_tasks IS 'Follow-up tasks and reminders linked to individual leads.';
COMMENT ON COLUMN public.lead_tasks.owner_id     IS 'Profile that owns this task; enforced by RLS (owner_id = auth.uid()).';
COMMENT ON COLUMN public.lead_tasks.due_date     IS 'Due timestamp (with time zone). If now() > due_date and is_completed = false → overdue.';
COMMENT ON COLUMN public.lead_tasks.is_completed IS 'Toggle via toggleTaskCompletion() server action.';

-- ---------------------------------------------------------------------------
-- 2. Performance indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lead_tasks_lead_id     ON public.lead_tasks (lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_owner_id    ON public.lead_tasks (owner_id);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_due_date    ON public.lead_tasks (due_date);
CREATE INDEX IF NOT EXISTS idx_lead_tasks_completed   ON public.lead_tasks (is_completed);
-- Compound: fast fetch of a lead's upcoming tasks
CREATE INDEX IF NOT EXISTS idx_lead_tasks_lead_upcoming
    ON public.lead_tasks (lead_id, is_completed, due_date);

-- ---------------------------------------------------------------------------
-- 3. Enable RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.lead_tasks ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. RLS Policies
--
--    Rule: A user can only see / modify tasks they own (owner_id = auth.uid()),
--          OR if they are ADMIN (full access).
--          SALES_SUPERVISOR can also see tasks on leads they manage.
-- ---------------------------------------------------------------------------

-- ── SELECT ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_tasks_select"
    ON public.lead_tasks FOR SELECT
    TO authenticated
    USING (
        -- ADMIN: see all tasks
        public.current_user_role() = 'ADMIN'
        OR
        -- Owner: see own tasks
        owner_id = auth.uid()
        OR
        -- SALES_SUPERVISOR: see tasks on leads they manage
        (
            public.current_user_role() = 'SALES_SUPERVISOR'
            AND lead_id IN (
                SELECT id FROM public.leads
                WHERE owner_id = auth.uid()
                   OR owner_id IN (SELECT id FROM public.profiles WHERE role = 'SALES_REP')
            )
        )
    );

-- ── INSERT ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_tasks_insert"
    ON public.lead_tasks FOR INSERT
    TO authenticated
    WITH CHECK (
        -- Always insert as yourself; RLS enforces owner_id = auth.uid()
        owner_id = auth.uid()
        OR
        public.current_user_role() = 'ADMIN'
    );

-- ── UPDATE ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_tasks_update"
    ON public.lead_tasks FOR UPDATE
    TO authenticated
    USING (
        public.current_user_role() = 'ADMIN'
        OR owner_id = auth.uid()
    )
    WITH CHECK (
        public.current_user_role() = 'ADMIN'
        OR owner_id = auth.uid()
    );

-- ── DELETE ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_tasks_delete"
    ON public.lead_tasks FOR DELETE
    TO authenticated
    USING (
        public.current_user_role() = 'ADMIN'
        OR owner_id = auth.uid()
    );

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_tasks TO authenticated;

-- =================================================================================
-- END OF MIGRATION 0009_create_lead_tasks_table.sql
-- =================================================================================
