-- =============================================================================
--  Manager assistant reports: scope + numbers. Run with ./supabase/tests/run_tests.sh
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
CREATE OR REPLACE FUNCTION pg_temp.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF;
    RAISE NOTICE 'pass: %', msg;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.refused(p_sql text, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pass: % (refused: %)', msg, left(SQLERRM, 60); RETURN; END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', msg;
END $$;

-- ---------------------------------------------------------------------------
-- Setup: workspace M (owner, team leader + rep1 in team A, rep2 in team B), workspace N
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('e1000000-0000-0000-0000-000000000001', 'owner@m.test', '{"full_name":"Owner M","company_name":"Mgr M"}'),
  ('e2000000-0000-0000-0000-000000000001', 'owner@n.test', '{"full_name":"Owner N","company_name":"Mgr N"}');
SELECT tenant_id AS tm FROM profiles WHERE id = 'e1000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS tn FROM profiles WHERE id = 'e2000000-0000-0000-0000-000000000001' \gset
SELECT set_config('t.tm', :'tm', false);
SELECT id AS leader_role FROM roles WHERE tenant_id = :'tm' AND name = 'قائد فريق' \gset
SELECT id AS rep_role FROM roles WHERE tenant_id = :'tm' AND name = 'موظفة مبيعات' \gset

INSERT INTO companies (id, tenant_id, name) VALUES ('e1c00000-0000-0000-0000-000000000001', :'tm', 'M Co');
INSERT INTO countries (id, tenant_id, company_id, name, code) VALUES ('e1c10000-0000-0000-0000-000000000001', :'tm', 'e1c00000-0000-0000-0000-000000000001', 'مصر', 'EG');
INSERT INTO branches (id, tenant_id, country_id, name) VALUES ('e1c20000-0000-0000-0000-000000000001', :'tm', 'e1c10000-0000-0000-0000-000000000001', 'القاهرة');
INSERT INTO teams (id, tenant_id, branch_id, name) VALUES
  ('e1c30000-0000-0000-0000-00000000000a', :'tm', 'e1c20000-0000-0000-0000-000000000001', 'Team A'),
  ('e1c30000-0000-0000-0000-00000000000b', :'tm', 'e1c20000-0000-0000-0000-000000000001', 'Team B');

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('e1000000-0000-0000-0000-00000000000c', 'leader@m.test', json_build_object('tenant_id', :'tm', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'leader_role')::jsonb, '{"full_name":"Leader A"}'),
  ('e1000000-0000-0000-0000-0000000000a1', 'rep1@m.test',   json_build_object('tenant_id', :'tm', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep One"}'),
  ('e1000000-0000-0000-0000-0000000000b2', 'rep2@m.test',   json_build_object('tenant_id', :'tm', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep Two"}');
UPDATE profiles SET team_id = 'e1c30000-0000-0000-0000-00000000000a' WHERE id IN ('e1000000-0000-0000-0000-00000000000c', 'e1000000-0000-0000-0000-0000000000a1');
UPDATE profiles SET team_id = 'e1c30000-0000-0000-0000-00000000000b' WHERE id = 'e1000000-0000-0000-0000-0000000000b2';
SELECT set_config('t.from', (now() - interval '1 hour')::text, false), set_config('t.to', (now() + interval '1 hour')::text, false);

-- Activity by Rep One (signed in as rep1)
SET ROLE authenticated;
SELECT pg_temp.login('e1000000-0000-0000-0000-0000000000a1');
INSERT INTO leads (owner_id, lead_name, unified_phone, lead_status) VALUES ('e1000000-0000-0000-0000-0000000000a1', 'عميل واحد', '+20991', 'جديد') RETURNING id AS l1 \gset
INSERT INTO call_logs (lead_id, lead_name, called_by, call_result) VALUES
  (:'l1', 'عميل واحد', 'e1000000-0000-0000-0000-0000000000a1', 'ANSWERED'),
  (:'l1', 'عميل واحد', 'e1000000-0000-0000-0000-0000000000a1', 'NO_ANSWER');
INSERT INTO lead_notes (lead_id, created_by, note_text) VALUES (:'l1', 'e1000000-0000-0000-0000-0000000000a1', 'مهتم بالتقسيط');
UPDATE leads SET lead_status = 'متابعة' WHERE id = :'l1';
INSERT INTO lead_tasks (lead_id, owner_id, title, due_date) VALUES (:'l1', 'e1000000-0000-0000-0000-0000000000a1', 'اتصال متابعة', now() + interval '1 day') RETURNING id AS task1 \gset
UPDATE lead_tasks SET is_completed = true WHERE id = :'task1';
RESET ROLE;
SELECT pg_temp.check((SELECT completed_at IS NOT NULL FROM lead_tasks WHERE id = :'task1'), 'completing a task stamps completed_at');
-- Rep Two's lead, untouched for 10 days (inserted by the system, not by a user)
SELECT pg_temp.login(NULL);
INSERT INTO leads (owner_id, lead_name, unified_phone, lead_status, created_at, tenant_id)
VALUES ('e1000000-0000-0000-0000-0000000000b2', 'عميل منسي', '+20992', 'جديد', now() - interval '10 days', :'tm');

-- ---------------------------------------------------------------------------
-- Scope
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT pg_temp.login('e1000000-0000-0000-0000-000000000001');   -- owner (ADMIN)
SELECT pg_temp.check((SELECT jsonb_array_length(mgr_scope_employees()) = 4), 'admin sees all 4 employees');
SELECT pg_temp.login('e1000000-0000-0000-0000-00000000000c');   -- team leader
SELECT pg_temp.check((SELECT array_agg(e->>'full_name' ORDER BY e->>'full_name') = ARRAY['Leader A','Rep One']
                      FROM jsonb_array_elements(mgr_scope_employees()) e), 'team leader sees only their team');
SELECT pg_temp.refused($$SELECT mgr_team_activity(now() - interval '1 day', now(), 'e1000000-0000-0000-0000-0000000000b2')$$,
                       'team leader cannot report on another team''s employee');
SELECT pg_temp.refused($$SELECT mgr_employee_timeline('e1000000-0000-0000-0000-000000000001', now() - interval '1 day', now())$$,
                       'team leader cannot open the owner''s timeline');
SELECT pg_temp.login('e1000000-0000-0000-0000-0000000000a1');   -- plain rep (no view_reports)
SELECT pg_temp.refused($$SELECT mgr_team_activity(now() - interval '1 day', now())$$, 'sales rep without view_reports is refused');
SELECT pg_temp.refused($$SELECT mgr_scope_employees()$$, 'sales rep cannot list employees');
SELECT pg_temp.login('e2000000-0000-0000-0000-000000000001');   -- other workspace admin
SELECT pg_temp.check((SELECT jsonb_array_length(mgr_scope_employees()) = 1), 'other workspace admin sees only their own people');
SELECT pg_temp.refused($$SELECT mgr_employee_timeline('e1000000-0000-0000-0000-0000000000a1', now() - interval '1 day', now())$$,
                       'cannot open an employee of another workspace');
SELECT pg_temp.refused($$SELECT _mgr_activity(current_setting('t.tm')::uuid, ARRAY['e1000000-0000-0000-0000-0000000000a1'::uuid], now() - interval '1 day', now())$$,
                       'internal report functions are not callable');
SELECT pg_temp.refused($$SELECT mgr_daily_snapshot_service(current_setting('t.tm')::uuid, now() - interval '1 day', now())$$,
                       'service snapshot is not callable by users');
SELECT pg_temp.refused($$SELECT * FROM ai_consume_for_tenant(current_setting('t.tm')::uuid)$$, 'users cannot spend another workspace''s AI quota');

-- ---------------------------------------------------------------------------
-- Numbers
-- ---------------------------------------------------------------------------
SELECT pg_temp.login('e1000000-0000-0000-0000-000000000001');
SELECT mgr_team_activity(current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz) AS act \gset
SELECT pg_temp.check((SELECT (e->>'calls')::int = 2 AND (e->>'calls_answered')::int = 1 AND (e->>'notes')::int = 1
                             AND (e->>'status_changes')::int = 1 AND (e->>'leads_created')::int = 1 AND (e->>'tasks_done')::int = 1
                             AND (e->>'leads_owned')::int = 1 AND e->>'last_activity_at' IS NOT NULL
                      FROM jsonb_array_elements((:'act'::jsonb)->'employees') e WHERE e->>'full_name' = 'Rep One'),
                     'Rep One: 2 calls (1 answered), 1 note, 1 status change, 1 lead, 1 task done');
SELECT pg_temp.check((SELECT (e->>'calls')::int = 0 AND e->>'last_activity_at' IS NULL
                      FROM jsonb_array_elements((:'act'::jsonb)->'employees') e WHERE e->>'full_name' = 'Rep Two'),
                     'Rep Two: no activity today');
SELECT pg_temp.check(((:'act'::jsonb)->'totals'->>'calls')::int = 2 AND ((:'act'::jsonb)->'totals'->>'active_employees')::int = 1,
                     'totals: 2 calls, 1 active employee');
SELECT pg_temp.check((SELECT (x->>'total')::int = 1 AND x->'by_transition'->0->>'from_status' = 'جديد'
                             AND x->'by_transition'->0->>'to_status' = 'متابعة' AND x->'recent'->0->>'changed_by_name' = 'Rep One'
                      FROM (SELECT mgr_status_changes(current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz) x) s),
                     'status change جديد → متابعة by Rep One');
SELECT pg_temp.check((SELECT (mgr_status_changes(current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz, NULL, 'مرفوض')->>'total')::int = 0),
                     'status filter works (none moved to مرفوض)');
SELECT pg_temp.check((SELECT (x->>'total')::int = 6
                      FROM (SELECT mgr_employee_timeline('e1000000-0000-0000-0000-0000000000a1', current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz) x) s),
                     'Rep One timeline: lead created, 2 calls, note, status change, task done');
SELECT pg_temp.check((SELECT (x->>'total')::int = 1 AND x->'leads'->0->>'lead_name' = 'عميل منسي' AND (x->'leads'->0->>'days_since')::int >= 9
                      FROM (SELECT mgr_stale_leads(3) x) s), 'stale leads: the untouched one (10 days)');
SELECT pg_temp.check((SELECT (mgr_stale_leads(3, NULL, ARRAY['جديد'])->>'total')::int = 0), 'stale leads can exclude statuses');
SELECT pg_temp.check((SELECT (x->>'total')::int = 2 AND (x->>'new_leads')::int = 1
                      FROM (SELECT mgr_pipeline(current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz) x) s),
                     'pipeline: 2 leads, 1 new in period');
SELECT pg_temp.login('e1000000-0000-0000-0000-00000000000c');
SELECT pg_temp.check((SELECT (mgr_stale_leads(3)->>'total')::int = 0), 'team leader does not see other team''s stale leads');
SELECT pg_temp.check((SELECT (mgr_daily_snapshot(current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz)->'activity'->'totals'->>'employees')::int = 2),
                     'leader snapshot covers their team only');

-- ---------------------------------------------------------------------------
-- Stored reports
-- ---------------------------------------------------------------------------
SELECT pg_temp.refused($$INSERT INTO manager_reports (report_date, period_from, period_to, snapshot, source, generated_by)
                         VALUES (current_date, now(), now(), '{}', 'manual', 'e1000000-0000-0000-0000-00000000000c')$$,
                       'team leader cannot store workspace reports');
SELECT pg_temp.login('e1000000-0000-0000-0000-000000000001');
INSERT INTO manager_reports (report_date, period_from, period_to, snapshot, source, generated_by)
VALUES (current_date, now() - interval '1 day', now(), '{"x":1}', 'manual', 'e1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 1 FROM manager_reports), 'admin stores and reads a report');
SELECT pg_temp.refused($$INSERT INTO manager_reports (report_date, period_from, period_to, snapshot, source, generated_by)
                         VALUES (current_date, now(), now(), '{}', 'scheduled', 'e1000000-0000-0000-0000-000000000001')$$,
                       'users cannot fake scheduled reports');
SELECT pg_temp.refused($$UPDATE manager_reports SET narrative = 'x'$$, 'reports cannot be edited');
SELECT pg_temp.login('e1000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.check((SELECT count(*) = 0 FROM manager_reports), 'sales rep cannot read workspace reports');
SELECT pg_temp.login('e2000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM manager_reports), 'other workspace cannot read the report');
RESET ROLE;

-- Service role (scheduled job)
SET ROLE service_role;
SELECT pg_temp.check((SELECT count(*) = 1 FROM mgr_report_tenants() WHERE tenant_id = current_setting('t.tm')::uuid) AND (SELECT count(*) = 0 FROM mgr_report_tenants() t JOIN tenants x ON x.id = t.tenant_id WHERE x.is_template), 'scheduled job lists usable workspaces (not the template)');
SELECT pg_temp.check((SELECT (mgr_daily_snapshot_service(current_setting('t.tm')::uuid, current_setting('t.from')::timestamptz, current_setting('t.to')::timestamptz)->'activity'->'totals'->>'employees')::int = 4),
                     'service snapshot covers the whole workspace');
SELECT pg_temp.check((SELECT allowed FROM ai_consume_for_tenant(current_setting('t.tm')::uuid)), 'scheduled job reserves AI quota for the workspace');
RESET ROLE;

\echo 'ALL MANAGER TESTS PASSED'
