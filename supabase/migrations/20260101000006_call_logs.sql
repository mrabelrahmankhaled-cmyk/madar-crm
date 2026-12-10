-- 0006_call_logs.sql
-- Description: Creates the call_logs table for tracking team calls

-- 1. Create the table
CREATE TABLE IF NOT EXISTS public.call_logs (
  id          UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  lead_id     UUID        REFERENCES public.leads(id) ON DELETE SET NULL,
  lead_name   TEXT        NOT NULL,
  called_by   UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  call_result TEXT        NOT NULL
                CHECK (call_result IN ('ANSWERED', 'NO_ANSWER', 'BUSY')),
  notes       TEXT,
  called_at   TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 2. Index for fast "today" queries
CREATE INDEX IF NOT EXISTS idx_call_logs_called_at  ON public.call_logs (called_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_logs_called_by  ON public.call_logs (called_by);
CREATE INDEX IF NOT EXISTS idx_call_logs_lead_id    ON public.call_logs (lead_id);

-- 3. Enable RLS
ALTER TABLE public.call_logs ENABLE ROW LEVEL SECURITY;

-- 4. SELECT: each user sees their own calls; supervisors/admins see all
CREATE POLICY "call_logs_select"
  ON public.call_logs FOR SELECT
  USING (
    called_by = auth.uid()
    OR public.current_user_role() IN ('ADMIN', 'SALES_SUPERVISOR', 'DATA_MANAGER')
  );

-- 5. INSERT: authenticated users can log their own calls
CREATE POLICY "call_logs_insert"
  ON public.call_logs FOR INSERT
  WITH CHECK (called_by = auth.uid());

-- 6. No UPDATE or DELETE (append-only like audit_logs)
