-- =================================================================================
-- 0008_enforce_strict_rls_for_data_managers.sql
-- Enforce STRICT owner_id = auth.uid() RLS for DATA_MANAGER and SALES_REP.
--
-- Context:
--   Migration 0001 created a broad policy "leads: admin and data_manager select all"
--   that allowed DATA_MANAGERs to see ALL leads.
--   Per the Mass Transfer business rule: after a DATA_MANAGER transfers their leads
--   to a SALES_REP, those leads must IMMEDIATELY disappear from the DATA_MANAGER's
--   view (because RLS strictly enforces owner_id = auth.uid() for DATA_MANAGERs).
--
-- Role Access Matrix after this migration:
--   ADMIN            → SELECT all leads
--   SALES_SUPERVISOR → SELECT own leads + all SALES_REP leads
--   DATA_MANAGER     → SELECT ONLY leads where owner_id = auth.uid()  ← STRICT
--   SALES_REP        → SELECT ONLY leads where owner_id = auth.uid()  ← STRICT
-- =================================================================================

-- ── 1. DROP the old broad DATA_MANAGER + ADMIN policy from migration 0001 ──────
--    These policies were created in 0001_initial_schema.sql and must be replaced.
DROP POLICY IF EXISTS "leads: admin and data_manager select all"  ON public.leads;
DROP POLICY IF EXISTS "leads: admin and data_manager update all"  ON public.leads;
DROP POLICY IF EXISTS "leads: admin and data_manager delete all"  ON public.leads;
DROP POLICY IF EXISTS "leads: admin and data_manager insert"      ON public.leads;

-- Also drop any policies from 0003 that overlap to avoid conflicts
DROP POLICY IF EXISTS "leads_select_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_insert_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_update_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_delete_policy" ON public.leads;

-- ── 2. DROP existing 0001 role-specific policies to recreate cleanly ───────────
DROP POLICY IF EXISTS "leads: supervisor select own and reps" ON public.leads;
DROP POLICY IF EXISTS "leads: rep select own only"            ON public.leads;
DROP POLICY IF EXISTS "leads: supervisor insert"              ON public.leads;
DROP POLICY IF EXISTS "leads: supervisor update own and reps" ON public.leads;
DROP POLICY IF EXISTS "leads: rep update own only"            ON public.leads;


-- =================================================================================
-- 3. RECREATE all SELECT policies with strict enforcement
-- =================================================================================

-- ADMIN: Full visibility
CREATE POLICY "leads: admin select all"
    ON public.leads FOR SELECT
    TO authenticated
    USING (public.current_user_role() = 'ADMIN');

-- DATA_MANAGER: STRICT — only their own leads (owner_id = auth.uid())
-- After mass transfer, transferred leads vanish immediately from their view.
CREATE POLICY "leads: data_manager select own only"
    ON public.leads FOR SELECT
    TO authenticated
    USING (
        public.current_user_role() = 'DATA_MANAGER'
        AND owner_id = auth.uid()
    );

-- SALES_SUPERVISOR: own leads + all SALES_REP leads
CREATE POLICY "leads: supervisor select own and reps"
    ON public.leads FOR SELECT
    TO authenticated
    USING (
        public.current_user_role() = 'SALES_SUPERVISOR'
        AND (
            owner_id = auth.uid()
            OR owner_id IN (
                SELECT id FROM public.profiles WHERE role = 'SALES_REP'
            )
        )
    );

-- SALES_REP: STRICT — only their own leads
CREATE POLICY "leads: rep select own only"
    ON public.leads FOR SELECT
    TO authenticated
    USING (
        public.current_user_role() = 'SALES_REP'
        AND owner_id = auth.uid()
    );


-- =================================================================================
-- 4. RECREATE INSERT policies
-- =================================================================================

-- ADMIN: Can insert leads for anyone
CREATE POLICY "leads: admin insert"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() = 'ADMIN');

-- DATA_MANAGER: Can insert leads (bulk import). Owner defaults to themselves.
CREATE POLICY "leads: data_manager insert"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() = 'DATA_MANAGER');

-- SALES_SUPERVISOR: Can create leads (owner_id defaults to themselves)
CREATE POLICY "leads: supervisor insert"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_role() = 'SALES_SUPERVISOR');

-- SALES_REP: Can insert leads owned by themselves only
-- (No explicit insert policy needed; denial by omission unless we add one)
-- We DO add it so SALES_REP can create leads for themselves:
CREATE POLICY "leads: rep insert own"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (
        public.current_user_role() = 'SALES_REP'
        AND owner_id = auth.uid()
    );


-- =================================================================================
-- 5. RECREATE UPDATE policies
-- =================================================================================

-- ADMIN: Can update any lead, including changing owner_id (mass transfer)
CREATE POLICY "leads: admin update all"
    ON public.leads FOR UPDATE
    TO authenticated
    USING     (public.current_user_role() = 'ADMIN')
    WITH CHECK (public.current_user_role() = 'ADMIN');

-- DATA_MANAGER: Can update their own leads AND can change owner_id
-- (this is what enables mass transfer — they set owner_id to the new SALES_REP)
CREATE POLICY "leads: data_manager update own"
    ON public.leads FOR UPDATE
    TO authenticated
    USING (
        public.current_user_role() = 'DATA_MANAGER'
        AND owner_id = auth.uid()
    )
    WITH CHECK (public.current_user_role() = 'DATA_MANAGER');

-- SALES_SUPERVISOR: Can update own leads + SALES_REP leads
CREATE POLICY "leads: supervisor update own and reps"
    ON public.leads FOR UPDATE
    TO authenticated
    USING (
        public.current_user_role() = 'SALES_SUPERVISOR'
        AND (
            owner_id = auth.uid()
            OR owner_id IN (
                SELECT id FROM public.profiles WHERE role = 'SALES_REP'
            )
        )
    )
    WITH CHECK (public.current_user_role() = 'SALES_SUPERVISOR');

-- SALES_REP: Can update only their own leads
CREATE POLICY "leads: rep update own only"
    ON public.leads FOR UPDATE
    TO authenticated
    USING (
        public.current_user_role() = 'SALES_REP'
        AND owner_id = auth.uid()
    )
    WITH CHECK (
        public.current_user_role() = 'SALES_REP'
        AND owner_id = auth.uid()
    );


-- =================================================================================
-- 6. RECREATE DELETE policies
-- =================================================================================

-- ADMIN: Can delete any lead
CREATE POLICY "leads: admin delete all"
    ON public.leads FOR DELETE
    TO authenticated
    USING (public.current_user_role() = 'ADMIN');

-- DATA_MANAGER: Can delete only their own leads
CREATE POLICY "leads: data_manager delete own"
    ON public.leads FOR DELETE
    TO authenticated
    USING (
        public.current_user_role() = 'DATA_MANAGER'
        AND owner_id = auth.uid()
    );

-- SALES_SUPERVISOR and SALES_REP → NO delete policy (denial by omission)

-- =================================================================================
-- END OF MIGRATION 0008_enforce_strict_rls_for_data_managers.sql
-- =================================================================================
