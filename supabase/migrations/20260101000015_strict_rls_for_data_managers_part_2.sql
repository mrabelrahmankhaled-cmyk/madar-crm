-- 0013_strict_rls_for_data_managers_part_2.sql
-- Description: Enforce STRICT RLS for DATA_MANAGER on audit_logs and call_logs.
-- By default, DATA_MANAGER should only see logs related to their own leads or their own actions.

-- 1. Fix audit_logs
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;

CREATE POLICY "audit_logs_select"
  ON public.audit_logs FOR SELECT
  USING (
    -- Admins see all logs
    public.current_user_role() = 'ADMIN'
    OR
    -- Sales Reps, Supervisors, and Data Managers see logs for leads they own
    (
      public.current_user_role() IN ('SALES_REP', 'SALES_SUPERVISOR', 'DATA_MANAGER')
      AND (
        (details->'new'->>'owner_id') = auth.uid()::text
        OR (details->'old'->>'owner_id') = auth.uid()::text
        OR user_id = auth.uid()
      )
    )
  );

-- 2. Fix call_logs
DROP POLICY IF EXISTS "call_logs_select" ON public.call_logs;

CREATE POLICY "call_logs_select"
  ON public.call_logs FOR SELECT
  USING (
    -- User sees their own calls
    called_by = auth.uid()
    -- Admins and Supervisors see all calls (Supervisors might be restricted to their team later, but for now they see all as before)
    OR public.current_user_role() IN ('ADMIN', 'SALES_SUPERVISOR')
  );
