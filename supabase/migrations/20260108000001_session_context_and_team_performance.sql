-- =============================================================================
--  Migration : 20260108000001_session_context_and_team_performance.sql
--
--  1. get_session_context(): everything a page needs about the signed-in user
--     in ONE round trip (was: profile + subscription + 6-8 has_permission
--     calls + 2 scope calls, partly sequential, on every navigation).
--  2. get_team_performance(): the /reports employee table in ONE grouped query
--     (was: 4 count queries per employee, ~96 requests for 24 employees).
--  3. Index for the audit_logs counts used by both reports.
--
--  Both functions are SECURITY INVOKER: they read through the caller's RLS
--  exactly like the queries they replace, so results and access are unchanged.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Session context
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_session_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_uid     uuid := auth.uid();
    v_tenant  uuid;
    v_sub     jsonb;
    v_profile jsonb;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;

    -- Works for locked workspaces too (SECURITY DEFINER inside).
    SELECT to_jsonb(s) INTO v_sub FROM public.get_my_subscription() s LIMIT 1;

    -- NULL when the workspace is locked: RLS then hides the profile as well.
    v_tenant := public.current_tenant_id();

    SELECT jsonb_build_object(
               'full_name',         p.full_name,
               'role',              p.role,
               'team_id',           p.team_id,
               'dynamic_role_id',   p.dynamic_role_id,
               'dynamic_role_name', r.name,
               'scope_level',       r.scope_level)
      INTO v_profile
      FROM public.profiles p
      LEFT JOIN public.roles r ON r.id = p.dynamic_role_id
     WHERE p.id = v_uid;

    IF v_profile IS NULL THEN
        RETURN jsonb_build_object(
            'user_id', v_uid, 'tenant_id', v_tenant, 'profile', NULL,
            'permissions', '[]'::jsonb, 'scope_ids', '[]'::jsonb,
            'transfer_scope_ids', '[]'::jsonb, 'subscription', v_sub);
    END IF;

    RETURN jsonb_build_object(
        'user_id',      v_uid,
        'tenant_id',    v_tenant,
        'profile',      v_profile,
        -- Same rule as every has_permission() check (roles + per-user overrides).
        'permissions',  COALESCE((SELECT jsonb_agg(pm.name ORDER BY pm.name)
                                    FROM public.permissions pm
                                   WHERE public.has_permission(pm.name)), '[]'::jsonb),
        'scope_ids',    COALESCE((SELECT jsonb_agg(x)
                                    FROM public.get_users_in_my_scope(v_uid) AS x), '[]'::jsonb),
        'transfer_scope_ids',
                        COALESCE((SELECT jsonb_agg(x)
                                    FROM public.get_transfer_users_in_my_scope(v_uid) AS x), '[]'::jsonb),
        'subscription', v_sub);
END;
$$;

REVOKE ALL ON FUNCTION public.get_session_context() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_session_context() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Team performance for /reports
-- ---------------------------------------------------------------------------
-- Same numbers as the per-employee queries it replaces:
--   assigned_leads = leads owned by the employee created since p_from
--   calls          = audit_logs PHONE_CALL since p_from
--   whatsapp       = audit_logs WHATSAPP_CHAT + UPDATE whose message mentions واتساب
-- Only employees the caller can see (RLS on profiles / leads / audit_logs).
CREATE OR REPLACE FUNCTION public.get_team_performance(p_user_ids uuid[], p_from timestamptz)
RETURNS TABLE (user_id uuid, full_name text, assigned_leads bigint, calls bigint, whatsapp bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    WITH u AS (
        SELECT p.id, p.full_name
          FROM public.profiles p
         WHERE p.id = ANY (p_user_ids)
    ),
    l AS (
        SELECT owner_id, count(*) AS c
          FROM public.leads
         WHERE owner_id = ANY (p_user_ids)
           AND created_at >= p_from
         GROUP BY owner_id
    ),
    a AS (
        SELECT al.user_id,
               count(*) FILTER (WHERE al.action = 'PHONE_CALL')    AS calls,
               count(*) FILTER (WHERE al.action = 'WHATSAPP_CHAT') AS wa_chat,
               count(*) FILTER (WHERE al.action = 'UPDATE'
                                  AND al.details->>'message' ILIKE '%واتساب%') AS wa_update
          FROM public.audit_logs al
         WHERE al.user_id = ANY (p_user_ids)
           AND al.created_at >= p_from
           AND al.action IN ('PHONE_CALL', 'WHATSAPP_CHAT', 'UPDATE')
         GROUP BY al.user_id
    )
    SELECT u.id,
           u.full_name,
           COALESCE(l.c, 0),
           COALESCE(a.calls, 0),
           COALESCE(a.wa_chat, 0) + COALESCE(a.wa_update, 0)
      FROM u
      LEFT JOIN l ON l.owner_id = u.id
      LEFT JOIN a ON a.user_id  = u.id;
$$;

REVOKE ALL ON FUNCTION public.get_team_performance(uuid[], timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_team_performance(uuid[], timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Index for the audit_logs counts (reports KPIs + team performance)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_action_created
    ON public.audit_logs (tenant_id, action, created_at);
