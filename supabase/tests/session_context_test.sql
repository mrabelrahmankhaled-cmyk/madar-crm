-- =============================================================================
--  get_session_context() and get_team_performance(): same answers as the
--  individual queries they replace, for an owner and for a sales rep.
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
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'pass: % (refused: %)', msg, left(SQLERRM, 60);
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', msg;
END $$;
-- has_permission() for every permission, as a sorted jsonb array (the old way)
CREATE OR REPLACE FUNCTION pg_temp.perms_old() RETURNS jsonb LANGUAGE sql AS $$
    SELECT COALESCE(jsonb_agg(name ORDER BY name), '[]'::jsonb) FROM permissions WHERE has_permission(name);
$$;
CREATE OR REPLACE FUNCTION pg_temp.sorted(j jsonb) RETURNS jsonb LANGUAGE sql AS $$
    SELECT COALESCE(jsonb_agg(v ORDER BY v), '[]'::jsonb) FROM jsonb_array_elements_text(j) v;
$$;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('5c000000-0000-0000-0000-000000000001', 'owner@ctx.test', '{"full_name":"Owner C","company_name":"Ctx Co"}');
SELECT tenant_id AS tc FROM profiles WHERE id = '5c000000-0000-0000-0000-000000000001' \gset
SELECT id AS rep_role FROM roles WHERE tenant_id = :'tc' AND name = 'موظفة مبيعات' \gset
INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('5c000000-0000-0000-0000-0000000000a1', 'rep@ctx.test', json_build_object('tenant_id', :'tc', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep C"}');

-- Activity: leads + audit_logs (calls / WhatsApp) for both users
SELECT pg_temp.login(NULL);
INSERT INTO leads (owner_id, lead_name, unified_phone, tenant_id) VALUES
  ('5c000000-0000-0000-0000-0000000000a1', 'L1', '9630001', :'tc'),
  ('5c000000-0000-0000-0000-0000000000a1', 'L2', '9630002', :'tc'),
  ('5c000000-0000-0000-0000-000000000001', 'L3', '9630003', :'tc');
INSERT INTO leads (owner_id, lead_name, unified_phone, tenant_id, created_at) VALUES
  ('5c000000-0000-0000-0000-0000000000a1', 'Old', '9630004', :'tc', now() - interval '60 days');
-- audit_logs_action_check does not (yet) allow PHONE_CALL / WHATSAPP_CHAT, which
-- the app writes. Relax it only for this test to exercise the counting logic.
SELECT pg_get_constraintdef(oid) AS audit_chk FROM pg_constraint WHERE conname = 'audit_logs_action_check' \gset
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_action_check;
INSERT INTO audit_logs (tenant_id, user_id, action, entity, entity_id, details) VALUES
  (:'tc', '5c000000-0000-0000-0000-0000000000a1', 'PHONE_CALL', 'leads', gen_random_uuid(), '{}'),
  (:'tc', '5c000000-0000-0000-0000-0000000000a1', 'PHONE_CALL', 'leads', gen_random_uuid(), '{}'),
  (:'tc', '5c000000-0000-0000-0000-0000000000a1', 'WHATSAPP_CHAT', 'leads', gen_random_uuid(), '{}'),
  (:'tc', '5c000000-0000-0000-0000-0000000000a1', 'UPDATE', 'leads', gen_random_uuid(), '{"message":"تواصل عبر واتساب"}'),
  (:'tc', '5c000000-0000-0000-0000-0000000000a1', 'UPDATE', 'leads', gen_random_uuid(), '{"message":"تغيير حالة"}'),
  (:'tc', '5c000000-0000-0000-0000-000000000001', 'PHONE_CALL', 'leads', gen_random_uuid(), '{}');

ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_action_check :audit_chk NOT VALID;

SET ROLE authenticated;

-- ── Owner ────────────────────────────────────────────────────────────────────
SELECT pg_temp.login('5c000000-0000-0000-0000-000000000001');
SELECT get_session_context() AS ctx \gset
SELECT set_config('t.ctx', :'ctx', false);
SELECT pg_temp.check((current_setting('t.ctx')::jsonb->>'tenant_id')::uuid = current_tenant_id(), 'owner: tenant_id');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'profile'->>'role' = 'ADMIN', 'owner: role');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'profile'->>'full_name' = 'Owner C', 'owner: full_name');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'permissions' = pg_temp.perms_old(), 'owner: permissions = has_permission() for each');
SELECT pg_temp.check(pg_temp.sorted(current_setting('t.ctx')::jsonb->'scope_ids')
                     = (SELECT jsonb_agg(x::text ORDER BY x::text) FROM get_users_in_my_scope(auth.uid()) x), 'owner: scope_ids');
SELECT pg_temp.check(pg_temp.sorted(current_setting('t.ctx')::jsonb->'transfer_scope_ids')
                     = (SELECT jsonb_agg(x::text ORDER BY x::text) FROM get_transfer_users_in_my_scope(auth.uid()) x), 'owner: transfer_scope_ids');
SELECT pg_temp.check((current_setting('t.ctx')::jsonb->'subscription'->>'has_access')::boolean, 'owner: subscription included');

-- Team performance vs the old per-employee queries (same role, same RLS)
SELECT pg_temp.check(
  (SELECT bool_and(
      tp.assigned_leads = (SELECT count(*) FROM leads WHERE owner_id = tp.user_id AND created_at >= now() - interval '7 days')
  AND tp.calls        = (SELECT count(*) FROM audit_logs WHERE user_id = tp.user_id AND action = 'PHONE_CALL' AND created_at >= now() - interval '7 days')
  AND tp.whatsapp     = (SELECT count(*) FROM audit_logs WHERE user_id = tp.user_id AND action = 'WHATSAPP_CHAT' AND created_at >= now() - interval '7 days')
                      + (SELECT count(*) FROM audit_logs WHERE user_id = tp.user_id AND action = 'UPDATE' AND details->>'message' ILIKE '%واتساب%' AND created_at >= now() - interval '7 days'))
     FROM get_team_performance(ARRAY(SELECT x FROM get_users_in_my_scope(auth.uid()) x), now() - interval '7 days') tp),
  'team performance equals the per-employee counts');
SELECT pg_temp.check(
  (SELECT assigned_leads = 2 AND calls = 2 AND whatsapp = 2 FROM get_team_performance(ARRAY['5c000000-0000-0000-0000-0000000000a1'::uuid], now() - interval '7 days')),
  'rep numbers: 2 new leads (old one excluded), 2 calls, 1 chat + 1 WhatsApp update');
SELECT pg_temp.check((SELECT count(*) = 2 FROM get_team_performance(ARRAY(SELECT x FROM get_users_in_my_scope(auth.uid()) x), now() - interval '7 days')),
  'one row per employee in scope');

-- ── Sales rep ────────────────────────────────────────────────────────────────
SELECT pg_temp.login('5c000000-0000-0000-0000-0000000000a1');
SELECT set_config('t.ctx', get_session_context()::text, false);
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'profile'->>'role' = 'SALES_REP', 'rep: role');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'profile'->>'dynamic_role_name' = 'موظفة مبيعات', 'rep: dynamic role name');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'permissions' = pg_temp.perms_old(), 'rep: permissions = has_permission() for each');
SELECT pg_temp.check(NOT (current_setting('t.ctx')::jsonb->'permissions') ? 'delete_clients', 'rep: no delete_clients');
SELECT pg_temp.check(pg_temp.sorted(current_setting('t.ctx')::jsonb->'scope_ids')
                     = (SELECT jsonb_agg(x::text ORDER BY x::text) FROM get_users_in_my_scope(auth.uid()) x), 'rep: scope_ids');
SELECT pg_temp.check(
  (SELECT count(*) FROM get_team_performance(ARRAY['5c000000-0000-0000-0000-000000000001'::uuid, '5c000000-0000-0000-0000-0000000000a1'::uuid], now() - interval '7 days'))
  = (SELECT count(*) FROM profiles WHERE id IN ('5c000000-0000-0000-0000-000000000001', '5c000000-0000-0000-0000-0000000000a1')),
  'rep: team performance only returns employees visible through RLS');

-- ── No session / anon / locked ───────────────────────────────────────────────
SELECT pg_temp.login(NULL);
SELECT pg_temp.check(get_session_context() IS NULL, 'no session: NULL');
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.refused($$SELECT get_session_context()$$, 'anon cannot call get_session_context');
SELECT pg_temp.refused($$SELECT * FROM get_team_performance(ARRAY[]::uuid[], now())$$, 'anon cannot call get_team_performance');
RESET ROLE;

UPDATE tenants SET status = 'suspended' WHERE id = :'tc';
SET ROLE authenticated;
SELECT pg_temp.login('5c000000-0000-0000-0000-000000000001');
SELECT set_config('t.ctx', get_session_context()::text, false);
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'profile' = 'null'::jsonb, 'locked workspace: no profile');
SELECT pg_temp.check(current_setting('t.ctx')::jsonb->'permissions' = '[]'::jsonb, 'locked workspace: no permissions');
SELECT pg_temp.check(NOT (current_setting('t.ctx')::jsonb->'subscription'->>'has_access')::boolean, 'locked workspace: subscription says no access');
RESET ROLE;
\echo ALL SESSION CONTEXT TESTS PASSED
