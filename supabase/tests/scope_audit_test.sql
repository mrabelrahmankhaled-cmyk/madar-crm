-- =============================================================================
--  Batch 5: migration 20260110000001
--   S11  team-level isolation on lead_notes / lead_tasks / call_logs
--   P9   tenant_auth_users(): one workspace only, service_role only
--   S13  sys_audit_logs actor from the x-madar-actor header (service role only)
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
CREATE OR REPLACE FUNCTION pg_temp.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false),
           set_config('request.jwt.claim.role', CASE WHEN p_uid IS NULL THEN '' ELSE 'authenticated' END, false),
           set_config('request.headers', '', false);
$$;
-- Service-role request carrying an optional x-madar-actor header
CREATE OR REPLACE FUNCTION pg_temp.as_service(p_actor text) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', '', false),
           set_config('request.jwt.claim.role', 'service_role', false),
           set_config('request.headers',
                      CASE WHEN p_actor IS NULL THEN '{}' ELSE json_build_object('x-madar-actor', p_actor)::text END, false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF;
    RAISE NOTICE 'pass: %', msg;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.refused(p_sql text, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'pass: % (refused: %)', msg, left(SQLERRM, 60);
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', msg;
END $$;
-- Last audit row for a record
CREATE OR REPLACE FUNCTION pg_temp.last_actor(p_record uuid) RETURNS text LANGUAGE sql AS $$
    SELECT coalesce(user_id::text, 'NULL') || '|' || user_name
    FROM sys_audit_logs WHERE record_id = p_record ORDER BY created_at DESC, id DESC LIMIT 1;
$$;

-- ── Setup: workspace T with two teams, workspace T2 ─────────────────────────
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('6d000000-0000-0000-0000-000000000001', 'ceo@scope.test', '{"full_name":"CEO S","company_name":"Scope Co"}'),
  ('6d000000-0000-0000-0000-000000000002', 'ceo@other.test', '{"full_name":"CEO O","company_name":"Other Co"}');
SELECT tenant_id AS t  FROM profiles WHERE id = '6d000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS t2 FROM profiles WHERE id = '6d000000-0000-0000-0000-000000000002' \gset
UPDATE tenants SET seat_limit_override = 20 WHERE id = :'t';
SELECT id AS rep_role  FROM roles WHERE tenant_id = :'t' AND name = 'موظفة مبيعات' \gset
SELECT id AS lead_role FROM roles WHERE tenant_id = :'t' AND name = 'قائد فريق' \gset
SELECT id AS vice_role FROM roles WHERE tenant_id = :'t' AND name = 'نائبة الرئيس التنفيذي' \gset

INSERT INTO companies (id, name, tenant_id) VALUES ('6d0000c0-0000-0000-0000-000000000001', 'Co', :'t');
INSERT INTO countries (id, company_id, name, code, tenant_id) VALUES ('6d0000c1-0000-0000-0000-000000000001', '6d0000c0-0000-0000-0000-000000000001', 'SY', 'SY', :'t');
INSERT INTO branches (id, country_id, name, tenant_id) VALUES ('6d0000b0-0000-0000-0000-000000000001', '6d0000c1-0000-0000-0000-000000000001', 'Branch', :'t');
INSERT INTO teams (id, branch_id, name, tenant_id) VALUES
  ('6d0000a0-0000-0000-0000-00000000000a', '6d0000b0-0000-0000-0000-000000000001', 'Team A', :'t'),
  ('6d0000a0-0000-0000-0000-00000000000b', '6d0000b0-0000-0000-0000-000000000001', 'Team B', :'t');

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('6d000000-0000-0000-0000-0000000000a1', 'supa@scope.test', json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'lead_role')::jsonb, '{"full_name":"Sup A"}'),
  ('6d000000-0000-0000-0000-0000000000a2', 'repa@scope.test', json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep A"}'),
  ('6d000000-0000-0000-0000-0000000000b1', 'supb@scope.test', json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'lead_role')::jsonb, '{"full_name":"Sup B"}'),
  ('6d000000-0000-0000-0000-0000000000b2', 'repb@scope.test', json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep B"}'),
  ('6d000000-0000-0000-0000-0000000000c1', 'vice@scope.test', json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'vice_role')::jsonb, '{"full_name":"Vice"}');
UPDATE profiles SET team_id = '6d0000a0-0000-0000-0000-00000000000a' WHERE id IN ('6d000000-0000-0000-0000-0000000000a1', '6d000000-0000-0000-0000-0000000000a2');
UPDATE profiles SET team_id = '6d0000a0-0000-0000-0000-00000000000b' WHERE id IN ('6d000000-0000-0000-0000-0000000000b1', '6d000000-0000-0000-0000-0000000000b2');

-- Leads LA (rep A), LB (rep B), LX (other workspace)
INSERT INTO leads (id, owner_id, lead_name, unified_phone, tenant_id) VALUES
  ('6d00001e-0000-0000-0000-00000000000a', '6d000000-0000-0000-0000-0000000000a2', 'LA', '9637000001', :'t'),
  ('6d00001e-0000-0000-0000-00000000000b', '6d000000-0000-0000-0000-0000000000b2', 'LB', '9637000002', :'t'),
  ('6d00001e-0000-0000-0000-00000000000c', '6d000000-0000-0000-0000-000000000002', 'LX', '9637000003', :'t2');
INSERT INTO lead_notes (lead_id, created_by, note_text, tenant_id) VALUES
  ('6d00001e-0000-0000-0000-00000000000a', '6d000000-0000-0000-0000-0000000000a2', 'note A', :'t'),
  ('6d00001e-0000-0000-0000-00000000000b', '6d000000-0000-0000-0000-0000000000b2', 'note B', :'t'),
  ('6d00001e-0000-0000-0000-00000000000c', '6d000000-0000-0000-0000-000000000002', 'note X', :'t2');
INSERT INTO lead_tasks (lead_id, owner_id, title, due_date, tenant_id) VALUES
  ('6d00001e-0000-0000-0000-00000000000a', '6d000000-0000-0000-0000-0000000000a2', 'task A', now(), :'t'),
  ('6d00001e-0000-0000-0000-00000000000b', '6d000000-0000-0000-0000-0000000000b2', 'task B', now(), :'t'),
  ('6d00001e-0000-0000-0000-00000000000c', '6d000000-0000-0000-0000-000000000002', 'task X', now(), :'t2');
INSERT INTO call_logs (lead_id, lead_name, called_by, call_result, tenant_id) VALUES
  ('6d00001e-0000-0000-0000-00000000000a', 'LA', '6d000000-0000-0000-0000-0000000000a2', 'ANSWERED', :'t'),
  ('6d00001e-0000-0000-0000-00000000000b', 'LB', '6d000000-0000-0000-0000-0000000000b2', 'ANSWERED', :'t'),
  ('6d00001e-0000-0000-0000-00000000000c', 'LX', '6d000000-0000-0000-0000-000000000002', 'ANSWERED', :'t2');

-- ── S11 ──────────────────────────────────────────────────────────────────────
SELECT pg_temp.check(NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('lead_notes','lead_tasks','call_logs')
      AND (coalesce(qual,'') || coalesce(with_check,'')) LIKE '%SALES_SUPERVISOR%'), 'S11: no SALES_SUPERVISOR checks left on notes/tasks/calls');
SELECT pg_temp.check(NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('lead_notes','lead_tasks','call_logs')
      AND (coalesce(qual,'') || coalesce(with_check,'')) ~ '(?<!SELECT )(current_user_role|auth\.uid|has_permission|get_users_in_my_scope)\('),
    'S11: every function call in the new policies is wrapped in (SELECT ...)');

SET ROLE authenticated;
SELECT pg_temp.login('6d000000-0000-0000-0000-0000000000a1');  -- Sup A (team A)
SELECT pg_temp.check((SELECT string_agg(note_text, ',' ORDER BY note_text) FROM lead_notes) = 'note A', 'S11: team A supervisor sees team A notes only');
SELECT pg_temp.check((SELECT string_agg(title, ',' ORDER BY title) FROM lead_tasks) = 'task A', 'S11: team A supervisor sees team A tasks only');
SELECT pg_temp.check((SELECT string_agg(lead_name, ',' ORDER BY lead_name) FROM call_logs) = 'LA', 'S11: team A supervisor sees team A calls only');
SELECT pg_temp.check((SELECT count(*) FROM lead_notes WHERE lead_id = '6d00001e-0000-0000-0000-00000000000b') = 0, 'S11: team A supervisor cannot read team B lead notes by id');
INSERT INTO lead_notes (lead_id, created_by, note_text) VALUES ('6d00001e-0000-0000-0000-00000000000a', '6d000000-0000-0000-0000-0000000000a1', 'sup A on A');
SELECT pg_temp.check(true, 'S11: team A supervisor can add a note on a team A lead');
SELECT pg_temp.refused($$INSERT INTO lead_notes (lead_id, created_by, note_text) VALUES ('6d00001e-0000-0000-0000-00000000000b', '6d000000-0000-0000-0000-0000000000a1', 'x')$$,
                       'S11: team A supervisor cannot add a note on a team B lead');

SELECT pg_temp.login('6d000000-0000-0000-0000-0000000000b1');  -- Sup B (team B)
SELECT pg_temp.check((SELECT string_agg(note_text, ',' ORDER BY note_text) FROM lead_notes) = 'note B', 'S11: team B supervisor sees team B notes only');
SELECT pg_temp.check((SELECT string_agg(title, ',' ORDER BY title) FROM lead_tasks) = 'task B', 'S11: team B supervisor sees team B tasks only');
SELECT pg_temp.check((SELECT string_agg(lead_name, ',' ORDER BY lead_name) FROM call_logs) = 'LB', 'S11: team B supervisor sees team B calls only');

SELECT pg_temp.login('6d000000-0000-0000-0000-0000000000a2');  -- Rep A
SELECT pg_temp.check((SELECT string_agg(note_text, ',' ORDER BY note_text) FROM lead_notes) = 'note A,sup A on A', 'S11: rep sees notes on own leads only');
SELECT pg_temp.check((SELECT string_agg(title, ',' ORDER BY title) FROM lead_tasks) = 'task A', 'S11: rep sees own tasks only');
SELECT pg_temp.check((SELECT string_agg(lead_name, ',' ORDER BY lead_name) FROM call_logs) = 'LA', 'S11: rep sees own calls only');
SELECT pg_temp.refused($$INSERT INTO lead_notes (lead_id, created_by, note_text) VALUES ('6d00001e-0000-0000-0000-00000000000b', '6d000000-0000-0000-0000-0000000000a2', 'x')$$,
                       'S11: rep cannot add a note on another rep''s lead');

SELECT pg_temp.login('6d000000-0000-0000-0000-000000000001');  -- CEO
SELECT pg_temp.check((SELECT string_agg(note_text, ',' ORDER BY note_text) FROM lead_notes) = 'note A,note B,sup A on A', 'S11: CEO sees all notes of the workspace (not the other workspace)');
SELECT pg_temp.check((SELECT string_agg(title, ',' ORDER BY title) FROM lead_tasks) = 'task A,task B', 'S11: CEO sees all tasks of the workspace');
SELECT pg_temp.check((SELECT string_agg(lead_name, ',' ORDER BY lead_name) FROM call_logs) = 'LA,LB', 'S11: CEO sees all calls of the workspace');

SELECT pg_temp.login('6d000000-0000-0000-0000-0000000000c1');  -- Vice CEO (scope ALL, legacy supervisor)
SELECT pg_temp.check((SELECT string_agg(note_text, ',' ORDER BY note_text) FROM lead_notes) = 'note A,note B,sup A on A', 'S11: company-wide role (scope ALL) still sees all notes');
SELECT pg_temp.check((SELECT string_agg(title, ',' ORDER BY title) FROM lead_tasks) = 'task A,task B', 'S11: company-wide role still sees all tasks');
SELECT pg_temp.check((SELECT string_agg(lead_name, ',' ORDER BY lead_name) FROM call_logs) = 'LA,LB', 'S11: company-wide role still sees all calls');

SELECT pg_temp.login('6d000000-0000-0000-0000-000000000002');  -- other workspace
SELECT pg_temp.check((SELECT string_agg(note_text, ',') FROM lead_notes) = 'note X'
                 AND (SELECT string_agg(title, ',') FROM lead_tasks) = 'task X'
                 AND (SELECT string_agg(lead_name, ',') FROM call_logs) = 'LX', 'S11: other workspace sees only its own rows');
RESET ROLE;

-- ── P9 ───────────────────────────────────────────────────────────────────────
SELECT pg_temp.check(NOT has_function_privilege('anon', 'public.tenant_auth_users(uuid)', 'EXECUTE'), 'P9: anon cannot execute tenant_auth_users');
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.tenant_auth_users(uuid)', 'EXECUTE'), 'P9: authenticated cannot execute tenant_auth_users');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                                 WHERE p.oid = 'public.tenant_auth_users(uuid)'::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'),
                     'P9: PUBLIC cannot execute tenant_auth_users');
SELECT pg_temp.check(has_function_privilege('service_role', 'public.tenant_auth_users(uuid)', 'EXECUTE'), 'P9: service_role can execute tenant_auth_users');
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.audit_actor(uuid)', 'EXECUTE'), 'S13: audit_actor is not callable by users');

SET ROLE authenticated;
SELECT pg_temp.login('6d000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused(format('SELECT * FROM tenant_auth_users(%L)', :'t'), 'P9: a signed-in workspace owner cannot call it');
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.refused(format('SELECT * FROM tenant_auth_users(%L)', :'t'), 'P9: anon cannot call it');
RESET ROLE;

SET ROLE service_role;
SELECT pg_temp.as_service(NULL);
SELECT pg_temp.check((SELECT string_agg(email, ',' ORDER BY email) FROM tenant_auth_users(:'t'))
                     = 'ceo@scope.test,repa@scope.test,repb@scope.test,supa@scope.test,supb@scope.test,vice@scope.test',
                     'P9: returns exactly the users of the workspace');
SELECT pg_temp.check((SELECT string_agg(email, ',') FROM tenant_auth_users(:'t2')) = 'ceo@other.test', 'P9: other workspace returns only its own user');
SELECT pg_temp.check((SELECT count(*) FROM tenant_auth_users(gen_random_uuid())) = 0, 'P9: unknown workspace returns nothing');
SELECT pg_temp.check((SELECT user_metadata->>'full_name' FROM tenant_auth_users(:'t') WHERE email = 'supa@scope.test') = 'Sup A'
                 AND (SELECT app_metadata ? 'tenant_id' FROM tenant_auth_users(:'t') WHERE email = 'supa@scope.test'),
                     'P9: metadata returned like auth.admin.listUsers');
RESET ROLE;

-- ── S13 ──────────────────────────────────────────────────────────────────────
-- Service role on behalf of Sup A, then on behalf of the CEO, on the same lead
-- within seconds: each audit row keeps its own actor (the old 2-minute
-- back-patch rewrote both rows to whoever patched last).
SET ROLE service_role;
SELECT pg_temp.as_service('6d000000-0000-0000-0000-0000000000a1');
UPDATE leads SET lead_status = 'step 1' WHERE id = '6d00001e-0000-0000-0000-00000000000a';
SELECT pg_temp.as_service('6d000000-0000-0000-0000-000000000001');
UPDATE leads SET lead_status = 'step 2' WHERE id = '6d00001e-0000-0000-0000-00000000000a';
RESET ROLE;
SELECT pg_temp.check((SELECT string_agg(coalesce(user_name, '?'), ',' ORDER BY new_data->>'lead_status')
                      FROM sys_audit_logs WHERE record_id = '6d00001e-0000-0000-0000-00000000000a'
                        AND new_data->>'lead_status' IN ('step 1', 'step 2')) = 'Sup A,CEO S',
                     'S13: back-to-back service writes keep their own actor');
SELECT pg_temp.check((SELECT user_id FROM sys_audit_logs WHERE record_id = '6d00001e-0000-0000-0000-00000000000a'
                        AND new_data->>'lead_status' = 'step 1') = '6d000000-0000-0000-0000-0000000000a1',
                     'S13: user_id recorded at insert time');

SET ROLE service_role;
SELECT pg_temp.as_service('6d000000-0000-0000-0000-000000000002');   -- member of ANOTHER workspace
UPDATE leads SET lead_status = 'step 3' WHERE id = '6d00001e-0000-0000-0000-00000000000a';
RESET ROLE;
SELECT pg_temp.check(pg_temp.last_actor('6d00001e-0000-0000-0000-00000000000a') = 'NULL|system', 'S13: actor from another workspace is ignored');

SET ROLE service_role;
SELECT pg_temp.as_service('not-a-uuid'' OR 1=1');
UPDATE leads SET lead_status = 'step 4' WHERE id = '6d00001e-0000-0000-0000-00000000000a';
SELECT pg_temp.as_service(NULL);  -- webhook / cron: no actor
UPDATE leads SET lead_status = 'step 5' WHERE id = '6d00001e-0000-0000-0000-00000000000b';
RESET ROLE;
SELECT pg_temp.check(pg_temp.last_actor('6d00001e-0000-0000-0000-00000000000a') = 'NULL|system', 'S13: malformed actor header is ignored');
SELECT pg_temp.check(pg_temp.last_actor('6d00001e-0000-0000-0000-00000000000b') = 'NULL|system', 'S13: service write without actor is "system"');

-- A signed-in user cannot claim to be someone else
SET ROLE authenticated;
SELECT pg_temp.login('6d000000-0000-0000-0000-0000000000a2');
SELECT set_config('request.headers', json_build_object('x-madar-actor', '6d000000-0000-0000-0000-000000000001')::text, false);
UPDATE leads SET lead_status = 'by rep' WHERE id = '6d00001e-0000-0000-0000-00000000000a';
RESET ROLE;
SELECT pg_temp.check(pg_temp.last_actor('6d00001e-0000-0000-0000-00000000000a') = '6d000000-0000-0000-0000-0000000000a2|Rep A', 'S13: signed-in user is recorded from the JWT (header ignored)');

-- Insert (CREATE) and permission changes are attributed too
SET ROLE service_role;
SELECT pg_temp.as_service('6d000000-0000-0000-0000-000000000001');
INSERT INTO leads (id, owner_id, lead_name, unified_phone, tenant_id)
VALUES ('6d00001e-0000-0000-0000-00000000000d', '6d000000-0000-0000-0000-0000000000a2', 'LD', '9637000004', :'t');
INSERT INTO user_permissions (user_id, permission_id, is_granted, tenant_id)
SELECT '6d000000-0000-0000-0000-0000000000a2', id, true, :'t' FROM permissions WHERE name = 'export_excel';
RESET ROLE;
SELECT pg_temp.check(pg_temp.last_actor('6d00001e-0000-0000-0000-00000000000d') = '6d000000-0000-0000-0000-000000000001|CEO S', 'S13: service-role insert (createLead / import) attributed to the caller');
SELECT pg_temp.check(pg_temp.last_actor('6d000000-0000-0000-0000-0000000000a2') = '6d000000-0000-0000-0000-000000000001|CEO S', 'S13: permission change attributed to the caller');

-- Migration is idempotent
\i migrations/20260110000001_scope_rls_tenant_users_audit_actor.sql
SELECT pg_temp.check((SELECT count(*) FROM pg_policies WHERE tablename IN ('lead_notes','lead_tasks','call_logs')) = 13, 'migration re-runs cleanly (policy count unchanged)');

\echo ALL SCOPE/AUDIT TESTS PASSED
