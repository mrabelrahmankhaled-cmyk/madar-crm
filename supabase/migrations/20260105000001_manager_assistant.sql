-- =============================================================================
--  Migration : 20260105000001_manager_assistant.sql
--  Manager assistant ("اسأل مدار") + daily manager report
--
--  Lead change history comes from sys_audit_logs (DB trigger on leads: full
--  old/new rows, every change whatever the app path).
--  Numbers are computed here, in SQL, never by the AI model. The model only
--  chooses which of these reports to run and explains the results.
--
--  Scope: an ADMIN sees every employee of the workspace; anyone else with the
--  'view_reports' permission sees get_users_in_my_scope() (team / branch /
--  country per their role). Nobody else can call these functions.
--
--  1. lead_tasks.completed_at (+ trigger) so "tasks done today" is measurable
--  2. internal report functions _mgr_*(tenant, users[], from, to)
--  3. public wrappers mgr_*()  (caller's workspace + scope)
--  4. manager_reports (stored daily reports) + service-role snapshot
--  5. AI quota helper for the scheduled job (service role)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Task completion time
-- ---------------------------------------------------------------------------
ALTER TABLE public.lead_tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_lead_tasks_completed_at ON public.lead_tasks (tenant_id, completed_at) WHERE completed_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.lead_tasks_completed_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.is_completed AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.is_completed, FALSE)) THEN
        NEW.completed_at := NOW();
    ELSIF NOT NEW.is_completed THEN
        NEW.completed_at := NULL;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS lead_tasks_completed_at ON public.lead_tasks;
CREATE TRIGGER lead_tasks_completed_at BEFORE INSERT OR UPDATE OF is_completed ON public.lead_tasks
    FOR EACH ROW EXECUTE FUNCTION public.lead_tasks_completed_at();

-- Helpful indexes for per-employee activity in a time window
CREATE INDEX IF NOT EXISTS idx_call_logs_tenant_called_at ON public.call_logs (tenant_id, called_at);
CREATE INDEX IF NOT EXISTS idx_lead_notes_tenant_created_at ON public.lead_notes (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_tenant_created_at ON public.sys_audit_logs (tenant_id, created_at) WHERE table_name = 'leads';

-- ---------------------------------------------------------------------------
-- 2. Scope
-- ---------------------------------------------------------------------------
-- Employees the caller may report on. Raises when the caller may not.
CREATE OR REPLACE FUNCTION public._mgr_allowed_users()
RETURNS UUID[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_tenant UUID := public.current_tenant_id();
    v_role   TEXT;
BEGIN
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
    END IF;
    SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = auth.uid() AND p.tenant_id = v_tenant;
    IF v_role = 'ADMIN' THEN
        RETURN ARRAY(SELECT p.id FROM public.profiles p WHERE p.tenant_id = v_tenant);
    ELSIF public.has_permission('view_reports') THEN
        RETURN ARRAY(SELECT u FROM public.get_users_in_my_scope(auth.uid()) u);
    END IF;
    RAISE EXCEPTION 'reports not allowed' USING ERRCODE = '42501';
END $$;

-- Narrow the scope to one employee (must be inside the scope).
CREATE OR REPLACE FUNCTION public._mgr_pick(p_allowed UUID[], p_user UUID)
RETURNS UUID[] LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF p_user IS NULL THEN RETURN p_allowed; END IF;
    IF NOT (p_user = ANY (p_allowed)) THEN
        RAISE EXCEPTION 'employee outside your scope' USING ERRCODE = '42501';
    END IF;
    RETURN ARRAY[p_user];
END $$;

-- ---------------------------------------------------------------------------
-- 3. Report functions (internal: tenant + users given explicitly)
-- ---------------------------------------------------------------------------

-- Per-employee activity in [p_from, p_to)
CREATE OR REPLACE FUNCTION public._mgr_activity(p_tenant UUID, p_users UUID[], p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH u AS (
    SELECT p.id, p.full_name, p.role, p.is_active
    FROM public.profiles p WHERE p.tenant_id = p_tenant AND p.id = ANY (p_users)
), c AS (
    SELECT called_by AS uid, count(*) AS total,
           count(*) FILTER (WHERE call_result = 'ANSWERED')  AS answered,
           count(*) FILTER (WHERE call_result = 'NO_ANSWER') AS no_answer,
           count(*) FILTER (WHERE call_result = 'BUSY')      AS busy,
           max(called_at) AS last_at
    FROM public.call_logs
    WHERE tenant_id = p_tenant AND called_by = ANY (p_users) AND called_at >= p_from AND called_at < p_to
    GROUP BY 1
), n AS (
    SELECT created_by AS uid, count(*) AS total, max(created_at) AS last_at
    FROM public.lead_notes
    WHERE tenant_id = p_tenant AND created_by = ANY (p_users) AND created_at >= p_from AND created_at < p_to
    GROUP BY 1
), a AS (
    SELECT user_id AS uid,
           count(*) FILTER (WHERE action = 'UPDATE' AND (old_data->>'lead_status') IS DISTINCT FROM (new_data->>'lead_status')) AS status_changes,
           count(*) FILTER (WHERE action = 'UPDATE' AND (old_data->>'owner_id') IS DISTINCT FROM (new_data->>'owner_id')) AS transfers,
           count(*) FILTER (WHERE action = 'CREATE') AS leads_created,
           max(created_at) FILTER (WHERE action = 'CREATE'
                 OR (action = 'UPDATE' AND ((old_data->>'lead_status') IS DISTINCT FROM (new_data->>'lead_status')
                     OR (old_data->>'owner_id') IS DISTINCT FROM (new_data->>'owner_id')))) AS last_at
    FROM public.sys_audit_logs
    WHERE tenant_id = p_tenant AND table_name = 'leads' AND user_id = ANY (p_users)
      AND created_at >= p_from AND created_at < p_to
    GROUP BY 1
), t AS (
    SELECT owner_id AS uid,
           count(*) FILTER (WHERE is_completed AND completed_at >= p_from AND completed_at < p_to) AS done,
           count(*) FILTER (WHERE NOT is_completed AND due_date < NOW()) AS overdue,
           max(completed_at) FILTER (WHERE completed_at >= p_from AND completed_at < p_to) AS last_at
    FROM public.lead_tasks
    WHERE tenant_id = p_tenant AND owner_id = ANY (p_users)
    GROUP BY 1
), o AS (
    SELECT owner_id AS uid, count(*) AS owned
    FROM public.leads
    WHERE tenant_id = p_tenant AND deleted_at IS NULL AND owner_id = ANY (p_users)
    GROUP BY 1
), rows AS (
    SELECT u.id, u.full_name, u.role, u.is_active,
           COALESCE(c.total, 0) AS calls, COALESCE(c.answered, 0) AS calls_answered,
           COALESCE(c.no_answer, 0) AS calls_no_answer, COALESCE(c.busy, 0) AS calls_busy,
           COALESCE(n.total, 0) AS notes,
           COALESCE(a.status_changes, 0) AS status_changes, COALESCE(a.transfers, 0) AS transfers,
           COALESCE(a.leads_created, 0) AS leads_created,
           COALESCE(t.done, 0) AS tasks_done, COALESCE(t.overdue, 0) AS tasks_overdue,
           COALESCE(o.owned, 0) AS leads_owned,
           GREATEST(c.last_at, n.last_at, a.last_at, t.last_at) AS last_activity_at
    FROM u
    LEFT JOIN c ON c.uid = u.id LEFT JOIN n ON n.uid = u.id LEFT JOIN a ON a.uid = u.id
    LEFT JOIN t ON t.uid = u.id LEFT JOIN o ON o.uid = u.id
)
SELECT jsonb_build_object(
    'employees', COALESCE(jsonb_agg(to_jsonb(rows) ORDER BY rows.calls + rows.status_changes + rows.notes DESC, rows.full_name), '[]'::jsonb),
    'totals', jsonb_build_object(
        'calls', COALESCE(sum(rows.calls), 0), 'calls_answered', COALESCE(sum(rows.calls_answered), 0),
        'notes', COALESCE(sum(rows.notes), 0), 'status_changes', COALESCE(sum(rows.status_changes), 0),
        'transfers', COALESCE(sum(rows.transfers), 0), 'leads_created', COALESCE(sum(rows.leads_created), 0),
        'tasks_done', COALESCE(sum(rows.tasks_done), 0), 'tasks_overdue', COALESCE(sum(rows.tasks_overdue), 0),
        'active_employees', count(*) FILTER (WHERE rows.last_activity_at IS NOT NULL),
        'employees', count(*)))
FROM rows;
$$;

-- Lead status changes made by the given employees in [p_from, p_to)
CREATE OR REPLACE FUNCTION public._mgr_status_changes(p_tenant UUID, p_users UUID[], p_from TIMESTAMPTZ, p_to TIMESTAMPTZ,
                                                      p_to_status TEXT, p_limit INTEGER)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH ch AS (
    SELECT a.created_at, a.record_id AS lead_id,
           COALESCE(a.new_data->>'lead_name', a.old_data->>'lead_name') AS lead_name,
           a.old_data->>'lead_status' AS from_status, a.new_data->>'lead_status' AS to_status,
           a.user_id AS changed_by, COALESCE(p.full_name, a.user_name) AS changed_by_name
    FROM public.sys_audit_logs a
    LEFT JOIN public.profiles p ON p.id = a.user_id
    WHERE a.tenant_id = p_tenant AND a.table_name = 'leads' AND a.action = 'UPDATE'
      AND a.user_id = ANY (p_users)
      AND a.created_at >= p_from AND a.created_at < p_to
      AND (a.old_data->>'lead_status') IS DISTINCT FROM (a.new_data->>'lead_status')
      AND (p_to_status IS NULL OR a.new_data->>'lead_status' = p_to_status)
)
SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM ch),
    'by_transition', COALESCE((SELECT jsonb_agg(x ORDER BY x.count DESC) FROM (
        SELECT COALESCE(from_status, '—') AS from_status, COALESCE(to_status, '—') AS to_status, count(*) AS count
        FROM ch GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30) x), '[]'::jsonb),
    'by_employee', COALESCE((SELECT jsonb_agg(y ORDER BY y.count DESC) FROM (
        SELECT COALESCE(changed_by_name, '—') AS employee, count(*) AS count
        FROM ch GROUP BY 1 ORDER BY 2 DESC LIMIT 50) y), '[]'::jsonb),
    'recent', COALESCE((SELECT jsonb_agg(r ORDER BY r.created_at DESC) FROM (
        SELECT created_at, lead_id, lead_name, from_status, to_status, changed_by_name
        FROM ch ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 100)) r), '[]'::jsonb));
$$;

-- Everything one employee did in [p_from, p_to), newest first
CREATE OR REPLACE FUNCTION public._mgr_timeline(p_tenant UUID, p_user UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_limit INTEGER)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH ev AS (
    SELECT c.called_at AS at, 'call' AS type, c.lead_id, c.lead_name,
           c.call_result AS detail, left(c.notes, 200) AS extra
    FROM public.call_logs c
    WHERE c.tenant_id = p_tenant AND c.called_by = p_user AND c.called_at >= p_from AND c.called_at < p_to
    UNION ALL
    SELECT n.created_at, 'note', n.lead_id, l.lead_name, NULL, left(n.note_text, 200)
    FROM public.lead_notes n LEFT JOIN public.leads l ON l.id = n.lead_id
    WHERE n.tenant_id = p_tenant AND n.created_by = p_user AND n.created_at >= p_from AND n.created_at < p_to
    UNION ALL
    SELECT a.created_at,
           CASE WHEN a.action = 'CREATE' THEN 'lead_created'
                WHEN (a.old_data->>'owner_id') IS DISTINCT FROM (a.new_data->>'owner_id') THEN 'transfer'
                ELSE 'status_change' END,
           a.record_id, COALESCE(a.new_data->>'lead_name', a.old_data->>'lead_name'),
           CASE WHEN a.action = 'CREATE' THEN a.new_data->>'lead_status'
                WHEN (a.old_data->>'owner_id') IS DISTINCT FROM (a.new_data->>'owner_id')
                     THEN COALESCE(po.full_name, '—') || ' → ' || COALESCE(pn.full_name, '—')
                ELSE COALESCE(a.old_data->>'lead_status', '—') || ' → ' || COALESCE(a.new_data->>'lead_status', '—') END,
           NULL
    FROM public.sys_audit_logs a
    LEFT JOIN public.profiles po ON po.id::text = a.old_data->>'owner_id'
    LEFT JOIN public.profiles pn ON pn.id::text = a.new_data->>'owner_id'
    WHERE a.tenant_id = p_tenant AND a.table_name = 'leads' AND a.user_id = p_user
      AND a.created_at >= p_from AND a.created_at < p_to
      AND (a.action = 'CREATE'
           OR (a.action = 'UPDATE' AND ((a.old_data->>'lead_status') IS DISTINCT FROM (a.new_data->>'lead_status')
                                        OR (a.old_data->>'owner_id') IS DISTINCT FROM (a.new_data->>'owner_id'))))
    UNION ALL
    SELECT t.completed_at, 'task_done', t.lead_id, l.lead_name, NULL, left(t.title, 200)
    FROM public.lead_tasks t LEFT JOIN public.leads l ON l.id = t.lead_id
    WHERE t.tenant_id = p_tenant AND t.owner_id = p_user AND t.completed_at >= p_from AND t.completed_at < p_to
)
SELECT jsonb_build_object(
    'employee', (SELECT full_name FROM public.profiles WHERE id = p_user),
    'total', (SELECT count(*) FROM ev),
    'events', COALESCE((SELECT jsonb_agg(e ORDER BY e.at DESC) FROM (
        SELECT * FROM ev ORDER BY at DESC LIMIT LEAST(GREATEST(p_limit, 1), 200)) e), '[]'::jsonb));
$$;

-- Leads owned by the given employees with no call, note, status change or
-- transfer for at least p_days days.
CREATE OR REPLACE FUNCTION public._mgr_stale(p_tenant UUID, p_users UUID[], p_days INTEGER, p_exclude TEXT[], p_limit INTEGER)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH l AS (
    SELECT l.id, l.lead_name, l.lead_status, l.owner_id, l.created_at
    FROM public.leads l
    WHERE l.tenant_id = p_tenant AND l.deleted_at IS NULL AND l.owner_id = ANY (p_users)
      AND (p_exclude IS NULL OR l.lead_status IS NULL OR NOT (l.lead_status = ANY (p_exclude)))
), touch AS (
    SELECT l.*,
           GREATEST(
               l.created_at,
               (SELECT max(c.called_at) FROM public.call_logs c WHERE c.lead_id = l.id),
               (SELECT max(n.created_at) FROM public.lead_notes n WHERE n.lead_id = l.id),
               (SELECT max(a.created_at) FROM public.sys_audit_logs a
                 WHERE a.table_name = 'leads' AND a.record_id = l.id AND a.action = 'UPDATE'
                   AND ((a.old_data->>'lead_status') IS DISTINCT FROM (a.new_data->>'lead_status')
                        OR (a.old_data->>'owner_id') IS DISTINCT FROM (a.new_data->>'owner_id')))
           ) AS last_touch_at
    FROM l
), stale AS (
    SELECT t.*, (SELECT i.interest FROM public.lead_ai_insights i WHERE i.lead_id = t.id ORDER BY i.created_at DESC LIMIT 1) AS interest
    FROM touch t
    WHERE t.last_touch_at < NOW() - make_interval(days => GREATEST(p_days, 1))
)
SELECT jsonb_build_object(
    'days', GREATEST(p_days, 1),
    'total', (SELECT count(*) FROM stale),
    'hot', (SELECT count(*) FROM stale WHERE interest = 'hot'),
    'by_owner', COALESCE((SELECT jsonb_agg(x ORDER BY x.count DESC) FROM (
        SELECT COALESCE(p.full_name, '—') AS employee, count(*) AS count
        FROM stale s LEFT JOIN public.profiles p ON p.id = s.owner_id GROUP BY 1 ORDER BY 2 DESC LIMIT 50) x), '[]'::jsonb),
    'leads', COALESCE((SELECT jsonb_agg(r) FROM (
        SELECT s.id AS lead_id, s.lead_name, s.lead_status, p.full_name AS owner, s.interest,
               s.last_touch_at, (EXTRACT(EPOCH FROM (NOW() - s.last_touch_at)) / 86400)::int AS days_since
        FROM stale s LEFT JOIN public.profiles p ON p.id = s.owner_id
        ORDER BY (s.interest = 'hot') DESC NULLS LAST, (s.interest = 'warm') DESC NULLS LAST, s.last_touch_at ASC
        LIMIT LEAST(GREATEST(p_limit, 1), 100)) r), '[]'::jsonb));
$$;

-- Pipeline: current status distribution + new leads in the period
CREATE OR REPLACE FUNCTION public._mgr_pipeline(p_tenant UUID, p_users UUID[], p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH l AS (
    SELECT lead_status, lead_source, created_at FROM public.leads
    WHERE tenant_id = p_tenant AND deleted_at IS NULL AND owner_id = ANY (p_users)
)
SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM l),
    'by_status', COALESCE((SELECT jsonb_agg(x ORDER BY x.count DESC) FROM (
        SELECT COALESCE(lead_status, 'بدون حالة') AS status, count(*) AS count FROM l GROUP BY 1 ORDER BY 2 DESC LIMIT 40) x), '[]'::jsonb),
    'new_leads', (SELECT count(*) FROM l WHERE created_at >= p_from AND created_at < p_to),
    'new_by_source', COALESCE((SELECT jsonb_agg(y ORDER BY y.count DESC) FROM (
        SELECT COALESCE(lead_source, 'غير محدد') AS source, count(*) AS count FROM l
        WHERE created_at >= p_from AND created_at < p_to GROUP BY 1 ORDER BY 2 DESC LIMIT 20) y), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- 4. Public wrappers (signed-in caller; workspace + scope enforced)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mgr_scope_employees()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_users UUID[] := public._mgr_allowed_users();
BEGIN
    RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role, 'is_active', p.is_active)
                                      ORDER BY p.full_name)
                     FROM public.profiles p WHERE p.id = ANY (v_users)), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_lead_statuses()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_users UUID[] := public._mgr_allowed_users();
BEGIN
    RETURN COALESCE((SELECT jsonb_agg(s ORDER BY s) FROM (
        SELECT DISTINCT lead_status AS s FROM public.leads
        WHERE tenant_id = public.current_tenant_id() AND deleted_at IS NULL AND lead_status IS NOT NULL
        LIMIT 60) x), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_team_activity(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_user UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    RETURN public._mgr_activity(public.current_tenant_id(), public._mgr_pick(public._mgr_allowed_users(), p_user), p_from, p_to);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_status_changes(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_user UUID DEFAULT NULL,
                                                     p_to_status TEXT DEFAULT NULL, p_limit INTEGER DEFAULT 50)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    RETURN public._mgr_status_changes(public.current_tenant_id(), public._mgr_pick(public._mgr_allowed_users(), p_user),
                                      p_from, p_to, NULLIF(trim(p_to_status), ''), p_limit);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_employee_timeline(p_user UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_limit INTEGER DEFAULT 100)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF p_user IS NULL THEN RAISE EXCEPTION 'employee required'; END IF;
    PERFORM public._mgr_pick(public._mgr_allowed_users(), p_user);
    RETURN public._mgr_timeline(public.current_tenant_id(), p_user, p_from, p_to, p_limit);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_stale_leads(p_days INTEGER DEFAULT 3, p_user UUID DEFAULT NULL,
                                                  p_exclude_statuses TEXT[] DEFAULT NULL, p_limit INTEGER DEFAULT 30)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    RETURN public._mgr_stale(public.current_tenant_id(), public._mgr_pick(public._mgr_allowed_users(), p_user),
                             p_days, p_exclude_statuses, p_limit);
END $$;

CREATE OR REPLACE FUNCTION public.mgr_pipeline(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_user UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    RETURN public._mgr_pipeline(public.current_tenant_id(), public._mgr_pick(public._mgr_allowed_users(), p_user), p_from, p_to);
END $$;

-- ---------------------------------------------------------------------------
-- 5. Daily reports
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._mgr_snapshot(p_tenant UUID, p_users UUID[], p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object(
        'activity', public._mgr_activity(p_tenant, p_users, p_from, p_to),
        'status_changes', public._mgr_status_changes(p_tenant, p_users, p_from, p_to, NULL, 20),
        'stale', public._mgr_stale(p_tenant, p_users, 3, NULL, 15),
        'pipeline', public._mgr_pipeline(p_tenant, p_users, p_from, p_to));
$$;

-- Snapshot for the signed-in caller's scope (on-demand report)
CREATE OR REPLACE FUNCTION public.mgr_daily_snapshot(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    RETURN public._mgr_snapshot(public.current_tenant_id(), public._mgr_allowed_users(), p_from, p_to);
END $$;

-- Workspaces that get an automatic daily report: usable (not locked/template)
CREATE OR REPLACE FUNCTION public.mgr_report_tenants()
RETURNS TABLE (tenant_id UUID, tenant_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT t.id, t.name FROM public.tenants t
    WHERE NOT t.is_template
      AND (t.status IN ('active', 'past_due') OR (t.status = 'trial' AND t.trial_ends_at > NOW()))
    ORDER BY t.created_at;
$$;

-- Snapshot of a whole workspace (scheduled job, service role only)
CREATE OR REPLACE FUNCTION public.mgr_daily_snapshot_service(p_tenant UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public._mgr_snapshot(p_tenant, ARRAY(SELECT id FROM public.profiles WHERE tenant_id = p_tenant), p_from, p_to);
$$;

CREATE TABLE IF NOT EXISTS public.manager_reports (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    report_date   DATE        NOT NULL,                 -- calendar day in the app time zone
    period_from   TIMESTAMPTZ NOT NULL,
    period_to     TIMESTAMPTZ NOT NULL,
    snapshot      JSONB       NOT NULL,
    narrative     TEXT,                                 -- AI summary (NULL if AI unavailable)
    model         TEXT,
    source        TEXT        NOT NULL DEFAULT 'scheduled' CHECK (source IN ('scheduled', 'manual')),
    generated_by  UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_manager_reports_tenant_date ON public.manager_reports (tenant_id, report_date DESC, created_at DESC);
-- Fill tenant_id from the signed-in workspace (service role must pass it); no moves.
DROP TRIGGER IF EXISTS aaa_tenant_guard ON public.manager_reports;
CREATE TRIGGER aaa_tenant_guard BEFORE INSERT OR UPDATE ON public.manager_reports
    FOR EACH ROW EXECUTE FUNCTION public.tenant_guard();
ALTER TABLE public.manager_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.manager_reports;
CREATE POLICY tenant_isolation ON public.manager_reports AS RESTRICTIVE FOR ALL TO public
    USING (tenant_id = (SELECT public.current_tenant_id()))
    WITH CHECK (tenant_id = (SELECT public.current_tenant_id()));

-- Workspace-wide reports: workspace admins only
DROP POLICY IF EXISTS manager_reports_admin_read ON public.manager_reports;
CREATE POLICY manager_reports_admin_read ON public.manager_reports FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'ADMIN'));
DROP POLICY IF EXISTS manager_reports_admin_insert ON public.manager_reports;
CREATE POLICY manager_reports_admin_insert ON public.manager_reports FOR INSERT TO authenticated
    WITH CHECK (source = 'manual' AND generated_by = auth.uid()
                AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'ADMIN'));
GRANT SELECT, INSERT ON public.manager_reports TO authenticated;
REVOKE UPDATE, DELETE ON public.manager_reports FROM authenticated, anon;

-- ---------------------------------------------------------------------------
-- 6. AI quota for the scheduled job
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ai_consume_for_tenant(p_tenant UUID)
RETURNS TABLE (allowed BOOLEAN, used INTEGER, monthly_limit INTEGER)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_limit  INTEGER := public._ai_tenant_limit(p_tenant);
    v_period DATE := public._ai_period();
    v_used   INTEGER;
BEGIN
    IF v_limit IS NOT NULL AND v_limit <= 0 THEN
        RETURN QUERY SELECT FALSE, 0, v_limit; RETURN;
    END IF;
    INSERT INTO public.ai_usage AS u (tenant_id, period, requests) VALUES (p_tenant, v_period, 1)
    ON CONFLICT (tenant_id, period) DO UPDATE SET requests = u.requests + 1, updated_at = NOW()
        WHERE v_limit IS NULL OR u.requests < v_limit
    RETURNING u.requests INTO v_used;
    IF v_used IS NULL THEN
        SELECT u.requests INTO v_used FROM public.ai_usage u WHERE u.tenant_id = p_tenant AND u.period = v_period;
        RETURN QUERY SELECT FALSE, v_used, v_limit;
    ELSE
        RETURN QUERY SELECT TRUE, v_used, v_limit;
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Grants
-- ---------------------------------------------------------------------------
DO $$
DECLARE f TEXT;
BEGIN
    -- internal helpers: nobody but the owner / service role
    FOREACH f IN ARRAY ARRAY[
        'public._mgr_allowed_users()',
        'public._mgr_pick(uuid[], uuid)',
        'public._mgr_activity(uuid, uuid[], timestamptz, timestamptz)',
        'public._mgr_status_changes(uuid, uuid[], timestamptz, timestamptz, text, integer)',
        'public._mgr_timeline(uuid, uuid, timestamptz, timestamptz, integer)',
        'public._mgr_stale(uuid, uuid[], integer, text[], integer)',
        'public._mgr_pipeline(uuid, uuid[], timestamptz, timestamptz)',
        'public._mgr_snapshot(uuid, uuid[], timestamptz, timestamptz)',
        'public.lead_tasks_completed_at()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    END LOOP;
    -- service role only
    FOREACH f IN ARRAY ARRAY[
        'public.mgr_report_tenants()',
        'public.mgr_daily_snapshot_service(uuid, timestamptz, timestamptz)',
        'public.ai_consume_for_tenant(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END LOOP;
    -- signed-in users (scope checked inside)
    FOREACH f IN ARRAY ARRAY[
        'public.mgr_scope_employees()',
        'public.mgr_lead_statuses()',
        'public.mgr_team_activity(timestamptz, timestamptz, uuid)',
        'public.mgr_status_changes(timestamptz, timestamptz, uuid, text, integer)',
        'public.mgr_employee_timeline(uuid, timestamptz, timestamptz, integer)',
        'public.mgr_stale_leads(integer, uuid, text[], integer)',
        'public.mgr_pipeline(timestamptz, timestamptz, uuid)',
        'public.mgr_daily_snapshot(timestamptz, timestamptz)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END LOOP;
END $$;
