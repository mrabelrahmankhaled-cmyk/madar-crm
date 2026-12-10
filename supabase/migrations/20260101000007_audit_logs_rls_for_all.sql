-- 0007_audit_logs_rls_for_all.sql
-- Description: Allow all authenticated users to read audit_logs for their own leads' status changes

-- Drop existing restrictive policy
DROP POLICY IF EXISTS "Admins and Data Managers can view audit logs" ON public.audit_logs;

-- New policy: Admins & Data Managers see everything;
-- Sales Reps & Supervisors see only logs for leads they own (using details->'new'->>'owner_id')
CREATE POLICY "audit_logs_select"
  ON public.audit_logs FOR SELECT
  USING (
    -- Admins and Data Managers see all logs
    public.current_user_role() IN ('ADMIN', 'DATA_MANAGER')
    OR
    -- Sales Reps and Supervisors see logs for leads they own
    (
      public.current_user_role() IN ('SALES_REP', 'SALES_SUPERVISOR')
      AND (
        (details->'new'->>'owner_id') = auth.uid()::text
        OR (details->'old'->>'owner_id') = auth.uid()::text
      )
    )
  );
