-- 0002_audit_logs_enhancement.sql
-- Description: Enhances the existing audit_logs table to support global system auditing

-- 1. Rename existing columns
ALTER TABLE public.audit_logs
  RENAME COLUMN changed_by TO user_id;

ALTER TABLE public.audit_logs
  RENAME COLUMN record_id TO entity_id;

-- 2. Add new columns
ALTER TABLE public.audit_logs
  ADD COLUMN entity TEXT NOT NULL DEFAULT 'LEAD',
  ADD COLUMN details JSONB;

-- 3. Map existing data into `details` for backward compatibility
UPDATE public.audit_logs
SET details = CASE
  WHEN action = 'INSERT' THEN jsonb_build_object('new', new_data)
  WHEN action = 'UPDATE' THEN jsonb_build_object('old', old_data, 'new', new_data)
  WHEN action = 'DELETE' THEN jsonb_build_object('old', old_data)
END;

-- 4. Drop old columns
ALTER TABLE public.audit_logs
  DROP COLUMN old_data,
  DROP COLUMN new_data;

-- 5. Extend the action enum CHECK constraint
ALTER TABLE public.audit_logs
  DROP CONSTRAINT audit_logs_action_check,
  ADD CONSTRAINT audit_logs_action_check 
  CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'CREATE', 'IMPORT', 'EXPORT', 'LOGIN', 'LOGOUT'));

-- 6. Update the existing audit trigger for leads to match the new schema
CREATE OR REPLACE FUNCTION public.leads_audit_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id   UUID;
    v_details   JSONB;
    v_entity_id UUID;
BEGIN
    -- Safely resolve auth context; NULL if called outside an authenticated session
    BEGIN
        v_user_id := auth.uid();
    EXCEPTION WHEN OTHERS THEN
        v_user_id := NULL;
    END;

    CASE TG_OP
        WHEN 'INSERT' THEN
            v_details   := jsonb_build_object('new', to_jsonb(NEW));
            v_entity_id := NEW.id;
        WHEN 'UPDATE' THEN
            v_details   := jsonb_build_object('old', to_jsonb(OLD), 'new', to_jsonb(NEW));
            v_entity_id := NEW.id;
        WHEN 'DELETE' THEN
            v_details   := jsonb_build_object('old', to_jsonb(OLD));
            v_entity_id := OLD.id;
    END CASE;

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (v_user_id, TG_OP, 'LEAD', v_entity_id, v_details);

    RETURN COALESCE(NEW, OLD);
END;
$$;

-- 7. Add RLS Policies for the audit_logs table
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Only ADMIN and DATA_MANAGER can view audit logs
CREATE POLICY "Admins and Data Managers can view audit logs"
  ON public.audit_logs
  FOR SELECT
  USING (
    public.current_user_role() IN ('ADMIN', 'DATA_MANAGER')
  );

-- No one is allowed to UPDATE or DELETE audit logs, ensuring integrity
-- Note: Service role (e.g., our server actions) bypasses RLS and can INSERT records.
-- We also allow the leads_audit_fn (SECURITY DEFINER) to bypass RLS for INSERTS.
