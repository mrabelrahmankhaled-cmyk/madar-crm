-- =============================================================================
--  Batch 5 (S11, P9, S13)
--
--  1. S11  lead_notes / lead_tasks / call_logs: replace the legacy
--          SALES_SUPERVISOR checks (which let a supervisor see the records of
--          EVERY sales rep in the company) with the same role-and-scope model
--          as `leads`:
--            * notes / tasks / calls on a lead you can see
--              (view_all_clients, or the lead owner is in get_users_in_my_scope)
--            * tasks / calls owned or made by someone in your scope
--            * your own rows, and legacy ADMIN (unchanged)
--          Every auth.uid() / current_user_role() / has_permission() /
--          get_users_in_my_scope() call is wrapped in (SELECT ...) so it runs
--          once per query (Batch 3 initPlan pattern). UPDATE / DELETE policies
--          are unchanged.
--
--  2. P9   tenant_auth_users(p_tenant): the auth users of ONE workspace
--          (replaces paging through every auth user of the platform).
--          service_role only.
--
--  3. S13  sys_audit_logs actor: when the app writes with the service role on
--          behalf of a signed-in user, it sends the header `x-madar-actor:
--          <user id>`. PostgREST exposes request headers to the same
--          transaction, so the audit trigger records the right user at insert
--          time. This replaces the "update the rows of the last 2 minutes"
--          back-patching (which could credit the wrong user). The header is
--          honoured ONLY for service_role requests and only for a member of
--          the audited row's workspace; signed-in users are always recorded
--          from their own JWT.
--
--  Safe to re-run. No table data is changed.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. S11: scope-based policies
-- ---------------------------------------------------------------------------

-- lead_notes: visible / insertable when the lead is visible to you.
DROP POLICY IF EXISTS lead_notes_select ON public.lead_notes;
CREATE POLICY lead_notes_select ON public.lead_notes
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'ADMIN'::public.app_role
    OR (SELECT public.has_permission('view_all_clients'))
    OR EXISTS (
      SELECT 1 FROM public.leads l
      WHERE l.id = lead_notes.lead_id
        AND l.owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
    )
  );

DROP POLICY IF EXISTS lead_notes_insert ON public.lead_notes;
CREATE POLICY lead_notes_insert ON public.lead_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (SELECT public.current_user_role()) = 'ADMIN'::public.app_role
      OR (SELECT public.has_permission('view_all_clients'))
      OR EXISTS (
        SELECT 1 FROM public.leads l
        WHERE l.id = lead_notes.lead_id
          AND l.owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
      )
    )
  );

-- lead_tasks: own tasks, tasks of people in your scope, tasks on leads you can see.
DROP POLICY IF EXISTS lead_tasks_select ON public.lead_tasks;
CREATE POLICY lead_tasks_select ON public.lead_tasks
  FOR SELECT TO authenticated
  USING (
    (SELECT public.current_user_role()) = 'ADMIN'::public.app_role
    OR owner_id = (SELECT auth.uid())
    OR owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
    OR (lead_id IS NOT NULL AND (
          (SELECT public.has_permission('view_all_clients'))
          OR EXISTS (
            SELECT 1 FROM public.leads l
            WHERE l.id = lead_tasks.lead_id
              AND l.owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
          )))
  );

-- call_logs: own calls, calls made by people in your scope, calls on leads you can see.
DROP POLICY IF EXISTS call_logs_select ON public.call_logs;
CREATE POLICY call_logs_select ON public.call_logs
  FOR SELECT
  USING (
    called_by = (SELECT auth.uid())
    OR (SELECT public.current_user_role()) = 'ADMIN'::public.app_role
    OR called_by = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
    OR (lead_id IS NOT NULL AND (
          (SELECT public.has_permission('view_all_clients'))
          OR EXISTS (
            SELECT 1 FROM public.leads l
            WHERE l.id = call_logs.lead_id
              AND l.owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
          )))
  );

-- (lead_id / owner_id / called_by are already indexed on all three tables.)

-- ---------------------------------------------------------------------------
-- 2. P9: auth users of one workspace (service role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tenant_auth_users(p_tenant UUID)
RETURNS TABLE (
  id              UUID,
  email           TEXT,
  created_at      TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ,
  banned_until    TIMESTAMPTZ,
  user_metadata   JSONB,
  app_metadata    JSONB
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT u.id, u.email::text, u.created_at, u.last_sign_in_at, u.banned_until,
         COALESCE(u.raw_user_meta_data, '{}'::jsonb), COALESCE(u.raw_app_meta_data, '{}'::jsonb)
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.tenant_id = p_tenant
  ORDER BY u.created_at;
$$;
REVOKE ALL ON FUNCTION public.tenant_auth_users(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_auth_users(UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. S13: actor for sys_audit_logs, resolved inside the writing transaction
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_actor(p_tenant UUID, OUT actor_id UUID, OUT actor_name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_header TEXT;
BEGIN
  BEGIN
    actor_id := auth.uid();
  EXCEPTION WHEN OTHERS THEN
    actor_id := NULL;
  END;

  -- Service-role writes made on behalf of a signed-in user carry
  -- `x-madar-actor`. Ignored for every other role (users cannot spoof it).
  IF actor_id IS NULL THEN
    BEGIN
      IF auth.role() = 'service_role' THEN
        v_header := NULLIF(current_setting('request.headers', true), '')::json ->> 'x-madar-actor';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_header := NULL;
    END;
    IF v_header ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT p.id INTO actor_id
      FROM public.profiles p
      WHERE p.id = v_header::uuid
        AND (p_tenant IS NULL OR p.tenant_id = p_tenant);
    END IF;
  END IF;

  IF actor_id IS NOT NULL THEN
    SELECT p.full_name INTO actor_name FROM public.profiles p WHERE p.id = actor_id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_actor(UUID) FROM PUBLIC, anon, authenticated;

-- Same functions as migration 20260101000030; only the actor lookup changed.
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

  SELECT a.actor_id, a.actor_name INTO v_user_id, v_user_name
  FROM public.audit_actor(COALESCE(v_new_data ->> 'tenant_id', v_old_data ->> 'tenant_id')::uuid) a;

  INSERT INTO public.sys_audit_logs (
    table_name, record_id, action, old_data, new_data, user_id, user_name
  ) VALUES (
    TG_TABLE_NAME, v_record_id, v_action, v_old_data, v_new_data, v_user_id, COALESCE(v_user_name, 'system')
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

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

  SELECT a.actor_id, a.actor_name INTO v_user_id, v_user_name
  FROM public.audit_actor(COALESCE(v_new_data ->> 'tenant_id', v_old_data ->> 'tenant_id')::uuid) a;

  INSERT INTO public.sys_audit_logs (table_name, record_id, action, old_data, new_data, user_id, user_name)
  VALUES ('role_permissions', v_record_id, v_action, v_old_data, v_new_data, v_user_id, COALESCE(v_user_name, 'system'));

  RETURN COALESCE(NEW, OLD);
END;
$$;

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

  SELECT a.actor_id, a.actor_name INTO v_user_id, v_user_name
  FROM public.audit_actor(COALESCE(v_new_data ->> 'tenant_id', v_old_data ->> 'tenant_id')::uuid) a;

  INSERT INTO public.sys_audit_logs (table_name, record_id, action, old_data, new_data, user_id, user_name)
  VALUES ('user_permissions', v_record_id, v_action, v_old_data, v_new_data, v_user_id, COALESCE(v_user_name, 'system'));

  RETURN COALESCE(NEW, OLD);
END;
$$;
