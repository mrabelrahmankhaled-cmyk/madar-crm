-- =============================================================================
--  Migration : 0028_fix_sys_audit_logs.sql
--  Description: 
--    1. Enables RLS on sys_audit_logs with correct SELECT policy
--    2. Creates the generic audit trigger function that writes to sys_audit_logs
--    3. Attaches triggers to: leads, profiles, role_permissions, user_permissions
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Enable RLS and add SELECT policy for sys_audit_logs
-- ---------------------------------------------------------------------------

ALTER TABLE public.sys_audit_logs ENABLE ROW LEVEL SECURITY;

-- Drop any stale policies
DROP POLICY IF EXISTS "sys_audit_logs_select" ON public.sys_audit_logs;

-- Users with view_audit_logs permission OR legacy ADMIN role can read
CREATE POLICY "sys_audit_logs_select"
  ON public.sys_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    public.has_permission('view_audit_logs')
    OR
    public.current_user_role() = 'ADMIN'
  );

-- No one can modify audit logs directly (integrity protection)
-- INSERT is handled by SECURITY DEFINER triggers only


-- ---------------------------------------------------------------------------
-- 2. Generic Audit Trigger Function → writes to sys_audit_logs
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sys_audit_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   UUID;
  v_user_name TEXT;
  v_old_data  JSONB;
  v_new_data  JSONB;
  v_record_id UUID;
  v_action    TEXT;
BEGIN
  -- Resolve current auth context
  BEGIN
    v_user_id := auth.uid();
  EXCEPTION WHEN OTHERS THEN
    v_user_id := NULL;
  END;

  -- Resolve user display name
  IF v_user_id IS NOT NULL THEN
    SELECT full_name INTO v_user_name
    FROM public.profiles
    WHERE id = v_user_id;
  END IF;

  -- Map TG_OP to our action enum
  CASE TG_OP
    WHEN 'INSERT' THEN
      v_action    := 'CREATE';
      v_old_data  := NULL;
      v_new_data  := to_jsonb(NEW);
      v_record_id := NEW.id;
    WHEN 'UPDATE' THEN
      v_action    := 'UPDATE';
      v_old_data  := to_jsonb(OLD);
      v_new_data  := to_jsonb(NEW);
      v_record_id := NEW.id;
    WHEN 'DELETE' THEN
      v_action    := 'DELETE';
      v_old_data  := to_jsonb(OLD);
      v_new_data  := NULL;
      v_record_id := OLD.id;
  END CASE;

  INSERT INTO public.sys_audit_logs (
    table_name,
    record_id,
    action,
    old_data,
    new_data,
    user_id,
    user_name
  ) VALUES (
    TG_TABLE_NAME,
    v_record_id,
    v_action,
    v_old_data,
    v_new_data,
    v_user_id,
    COALESCE(v_user_name, 'system')
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;


-- ---------------------------------------------------------------------------
-- 3. Attach Triggers to Target Tables
-- ---------------------------------------------------------------------------

-- ── leads ──────────────────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS sys_audit_leads ON public.leads;
CREATE TRIGGER sys_audit_leads
  AFTER INSERT OR UPDATE OR DELETE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.sys_audit_fn();

-- ── profiles (user edits, role/team changes) ───────────────────────────────
DROP TRIGGER IF EXISTS sys_audit_profiles ON public.profiles;
CREATE TRIGGER sys_audit_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sys_audit_fn();

-- ── role_permissions (when admin edits role permissions) ───────────────────
-- role_permissions has composite PK (role_id, permission_id), no `id` column.
-- We need a wrapper that fabricates a UUID from the composite key.
CREATE OR REPLACE FUNCTION public.sys_audit_role_permissions_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   UUID;
  v_user_name TEXT;
  v_old_data  JSONB;
  v_new_data  JSONB;
  v_record_id UUID;
  v_action    TEXT;
BEGIN
  BEGIN v_user_id := auth.uid(); EXCEPTION WHEN OTHERS THEN v_user_id := NULL; END;

  IF v_user_id IS NOT NULL THEN
    SELECT full_name INTO v_user_name FROM public.profiles WHERE id = v_user_id;
  END IF;

  CASE TG_OP
    WHEN 'INSERT' THEN
      v_action    := 'CREATE';
      v_new_data  := to_jsonb(NEW);
      v_old_data  := NULL;
      v_record_id := NEW.role_id; -- use role_id as the representative UUID
    WHEN 'DELETE' THEN
      v_action    := 'DELETE';
      v_old_data  := to_jsonb(OLD);
      v_new_data  := NULL;
      v_record_id := OLD.role_id;
  END CASE;

  INSERT INTO public.sys_audit_logs (table_name, record_id, action, old_data, new_data, user_id, user_name)
  VALUES ('role_permissions', v_record_id, v_action, v_old_data, v_new_data, v_user_id, COALESCE(v_user_name, 'system'));

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sys_audit_role_permissions ON public.role_permissions;
CREATE TRIGGER sys_audit_role_permissions
  AFTER INSERT OR DELETE ON public.role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.sys_audit_role_permissions_fn();

-- ── user_permissions (when admin toggles individual user permissions) ───────
CREATE OR REPLACE FUNCTION public.sys_audit_user_permissions_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id   UUID;
  v_user_name TEXT;
  v_old_data  JSONB;
  v_new_data  JSONB;
  v_record_id UUID;
  v_action    TEXT;
BEGIN
  BEGIN v_user_id := auth.uid(); EXCEPTION WHEN OTHERS THEN v_user_id := NULL; END;

  IF v_user_id IS NOT NULL THEN
    SELECT full_name INTO v_user_name FROM public.profiles WHERE id = v_user_id;
  END IF;

  CASE TG_OP
    WHEN 'INSERT' THEN
      v_action    := 'CREATE';
      v_new_data  := to_jsonb(NEW);
      v_old_data  := NULL;
      v_record_id := NEW.user_id;
    WHEN 'UPDATE' THEN
      v_action    := 'UPDATE';
      v_old_data  := to_jsonb(OLD);
      v_new_data  := to_jsonb(NEW);
      v_record_id := NEW.user_id;
    WHEN 'DELETE' THEN
      v_action    := 'DELETE';
      v_old_data  := to_jsonb(OLD);
      v_new_data  := NULL;
      v_record_id := OLD.user_id;
  END CASE;

  INSERT INTO public.sys_audit_logs (table_name, record_id, action, old_data, new_data, user_id, user_name)
  VALUES ('user_permissions', v_record_id, v_action, v_old_data, v_new_data, v_user_id, COALESCE(v_user_name, 'system'));

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sys_audit_user_permissions ON public.user_permissions;
CREATE TRIGGER sys_audit_user_permissions
  AFTER INSERT OR UPDATE OR DELETE ON public.user_permissions
  FOR EACH ROW EXECUTE FUNCTION public.sys_audit_user_permissions_fn();
