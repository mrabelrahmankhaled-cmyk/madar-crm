-- =============================================================================
--  Migration : 20260109000001_audit_actions_indexes_rls.sql
--
--  1. audit_logs.action: allow every value the app writes. The old CHECK only
--     allowed INSERT/UPDATE/DELETE/CREATE/IMPORT/EXPORT/LOGIN/LOGOUT, so phone
--     call logs (PHONE_CALL) and RESTORE / MASS_TRANSFER / PERMANENT_DELETE
--     entries were rejected and silently lost (the app ignores the error).
--     Values found in the code (src/, SQL triggers) on 2026-12-15:
--       INSERT UPDATE DELETE (trigger TG_OP)   CREATE   IMPORT   EXPORT
--       PHONE_CALL  RESTORE  MASS_TRANSFER  PERMANENT_DELETE
--       WHATSAPP_CHAT (used by the AuditAction type, the audit page filter and
--                      the reports query)        LOGIN  LOGOUT (kept)
--     The new list is a superset of the old one, so existing rows stay valid.
--
--  2. Indexes: trigram search on name / phone, the leads list order, the
--     sidebar task badge, team lookups and per-employee audit counts.
--
--  3. RLS: wrap current_user_role() and auth.uid() in (SELECT ...) on
--     lead_notes, lead_tasks, audit_logs, call_logs and profiles so Postgres
--     evaluates them once per query (initPlan) instead of once per row.
--     The policies are rewritten from their CURRENT definitions in this
--     database (no hard-coded copies), and the meaning does not change.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. audit_logs.action
-- ---------------------------------------------------------------------------
ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_action_check CHECK (action IN (
    'INSERT', 'UPDATE', 'DELETE', 'CREATE',
    'IMPORT', 'EXPORT', 'LOGIN', 'LOGOUT',
    'PHONE_CALL', 'WHATSAPP_CHAT',
    'RESTORE', 'MASS_TRANSFER', 'PERMANENT_DELETE'
));

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------
-- pg_trgm: enable it if missing (Supabase keeps extensions in "extensions"),
-- then use whatever schema it actually lives in.
DO $$
DECLARE
    v_schema text;
BEGIN
    SELECT n.nspname INTO v_schema
      FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pg_trgm';

    IF v_schema IS NULL THEN
        CREATE SCHEMA IF NOT EXISTS extensions;
        CREATE EXTENSION pg_trgm WITH SCHEMA extensions;
        v_schema := 'extensions';
    END IF;

    -- "contains" search on name and phone (ILIKE '%...%')
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_leads_lead_name_trgm ON public.leads USING gin (lead_name %I.gin_trgm_ops)', v_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_leads_unified_phone_trgm ON public.leads USING gin (unified_phone %I.gin_trgm_ops)', v_schema);
END
$$;

-- Leads list: newest first within the workspace, excluding the recycle bin
CREATE INDEX IF NOT EXISTS idx_leads_tenant_created_active
    ON public.leads (tenant_id, created_at DESC) WHERE deleted_at IS NULL;

-- Sidebar badge: my open tasks due until today (runs on every page)
CREATE INDEX IF NOT EXISTS idx_lead_tasks_owner_open_due
    ON public.lead_tasks (owner_id, is_completed, due_date);

-- Team filters / scope lookups
CREATE INDEX IF NOT EXISTS idx_profiles_team_id
    ON public.profiles (team_id);

-- Per-employee audit counts (reports, team performance)
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_user_action_created
    ON public.audit_logs (tenant_id, user_id, action, created_at);

-- ---------------------------------------------------------------------------
-- 3. RLS: evaluate current_user_role() / auth.uid() once per query
-- ---------------------------------------------------------------------------
-- Rewrites each policy expression from pg_policies: every call that is not
-- already inside "(SELECT ...)" is wrapped. Running it twice changes nothing.
DO $$
DECLARE
    p          record;
    v_using    text;
    v_check    text;
    v_sql      text;
    -- (?<!SELECT ) : skip calls that are already wrapped
    c_role_re  constant text := '(?<!SELECT )(public\.)?current_user_role\(\)';
    c_uid_re   constant text := '(?<!SELECT )auth\.uid\(\)';
BEGIN
    FOR p IN
        SELECT schemaname, tablename, policyname, qual, with_check
          FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename IN ('lead_notes', 'lead_tasks', 'audit_logs', 'call_logs', 'profiles')
    LOOP
        v_using := p.qual;
        v_check := p.with_check;
        IF v_using IS NOT NULL THEN
            v_using := regexp_replace(v_using, c_role_re, '(SELECT public.current_user_role())', 'g');
            v_using := regexp_replace(v_using, c_uid_re,  '(SELECT auth.uid())', 'g');
        END IF;
        IF v_check IS NOT NULL THEN
            v_check := regexp_replace(v_check, c_role_re, '(SELECT public.current_user_role())', 'g');
            v_check := regexp_replace(v_check, c_uid_re,  '(SELECT auth.uid())', 'g');
        END IF;

        IF v_using IS DISTINCT FROM p.qual OR v_check IS DISTINCT FROM p.with_check THEN
            v_sql := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
            IF v_using IS NOT NULL THEN v_sql := v_sql || format(' USING (%s)', v_using); END IF;
            IF v_check IS NOT NULL THEN v_sql := v_sql || format(' WITH CHECK (%s)', v_check); END IF;
            EXECUTE v_sql;
        END IF;
    END LOOP;
END
$$;
