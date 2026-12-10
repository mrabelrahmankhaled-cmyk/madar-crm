-- =================================================================================
-- 0010_create_lead_notes_table.sql
-- Creates the lead_notes table for contextual, human-written notes on leads.
-- Column names match the existing database.ts type definitions exactly.
-- =================================================================================

-- ---------------------------------------------------------------------------
-- 1. Create the table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_notes (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),

    -- The lead this note belongs to. Cascade-delete when lead is removed.
    lead_id     UUID          NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,

    -- The profile who wrote the note.
    -- Column is named created_by to match the existing database.ts type.
    created_by  UUID          REFERENCES public.profiles(id) ON DELETE SET NULL,

    -- Note content — required, no upper bound (TEXT is variable-length).
    note_text   TEXT          NOT NULL CHECK (char_length(trim(note_text)) > 0),

    created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE  public.lead_notes IS 'Human-written notes attached to individual leads.';
COMMENT ON COLUMN public.lead_notes.created_by IS 'Author profile; SET NULL on profile deletion so notes are preserved.';
COMMENT ON COLUMN public.lead_notes.note_text  IS 'Plain-text note body. Empty-string constraint enforced at DB level.';

-- ---------------------------------------------------------------------------
-- 2. Auto-update updated_at trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_lead_notes_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_lead_notes_updated_at
    BEFORE UPDATE ON public.lead_notes
    FOR EACH ROW EXECUTE FUNCTION public.set_lead_notes_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Performance indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lead_notes_lead_id    ON public.lead_notes (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_notes_created_by ON public.lead_notes (created_by);

-- ---------------------------------------------------------------------------
-- 4. Enable RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.lead_notes ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 5. RLS Policies
--
--    SELECT:  A user can see notes if they have access to the underlying lead.
--             • ADMIN — all notes
--             • SALES_SUPERVISOR — notes on leads they manage (own + SALES_REP leads)
--             • DATA_MANAGER — notes on leads they own
--             • SALES_REP — notes on their own leads
--
--    INSERT:  Same access check — user must have access to the lead.
--             created_by is always set to auth.uid() by the server action.
--
--    UPDATE:  Only the note author can update their own note.
--
--    DELETE:  Only the note author or ADMIN can delete a note.
-- ---------------------------------------------------------------------------

-- ── SELECT ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_notes_select"
    ON public.lead_notes FOR SELECT
    TO authenticated
    USING (
        -- ADMIN: see all notes
        public.current_user_role() = 'ADMIN'
        OR
        -- Owner of the note's lead
        lead_id IN (
            SELECT id FROM public.leads WHERE owner_id = auth.uid()
        )
        OR
        -- SALES_SUPERVISOR: see notes on all SALES_REP leads too
        (
            public.current_user_role() = 'SALES_SUPERVISOR'
            AND lead_id IN (
                SELECT id FROM public.leads
                WHERE owner_id IN (
                    SELECT id FROM public.profiles WHERE role = 'SALES_REP'
                )
            )
        )
    );

-- ── INSERT ──────────────────────────────────────────────────────────────────
CREATE POLICY "lead_notes_insert"
    ON public.lead_notes FOR INSERT
    TO authenticated
    WITH CHECK (
        -- Must be the author
        created_by = auth.uid()
        AND (
            -- Must have access to the lead
            public.current_user_role() = 'ADMIN'
            OR lead_id IN (
                SELECT id FROM public.leads WHERE owner_id = auth.uid()
            )
            OR (
                public.current_user_role() = 'SALES_SUPERVISOR'
                AND lead_id IN (
                    SELECT id FROM public.leads
                    WHERE owner_id IN (
                        SELECT id FROM public.profiles WHERE role = 'SALES_REP'
                    )
                )
            )
        )
    );

-- ── UPDATE: only the author may edit ────────────────────────────────────────
CREATE POLICY "lead_notes_update"
    ON public.lead_notes FOR UPDATE
    TO authenticated
    USING  (created_by = auth.uid() OR public.current_user_role() = 'ADMIN')
    WITH CHECK (created_by = auth.uid() OR public.current_user_role() = 'ADMIN');

-- ── DELETE: author or ADMIN ──────────────────────────────────────────────────
CREATE POLICY "lead_notes_delete"
    ON public.lead_notes FOR DELETE
    TO authenticated
    USING (created_by = auth.uid() OR public.current_user_role() = 'ADMIN');

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_notes TO authenticated;

-- =================================================================================
-- END OF MIGRATION 0010_create_lead_notes_table.sql
-- =================================================================================
