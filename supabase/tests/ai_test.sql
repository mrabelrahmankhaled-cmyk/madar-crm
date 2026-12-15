-- =============================================================================
--  Phase 3.1 AI layer: quota + lead insights. Run with ./supabase/tests/run_tests.sh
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

-- Setup: two workspaces, a rep in X
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('c1000000-0000-0000-0000-000000000001', 'owner@x.test', '{"full_name":"Owner X","company_name":"AI X"}'),
  ('d1000000-0000-0000-0000-000000000001', 'owner@y.test', '{"full_name":"Owner Y","company_name":"AI Y"}');
SELECT tenant_id AS tx FROM profiles WHERE id = 'c1000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS ty FROM profiles WHERE id = 'd1000000-0000-0000-0000-000000000001' \gset
SELECT set_config('t.tx', :'tx', false), set_config('t.ty', :'ty', false);
INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('c1000000-0000-0000-0000-000000000002', 'rep@x.test',
   json_build_object('tenant_id', :'tx', 'role', 'SALES_REP')::jsonb, '{"full_name":"Rep X"}');

SELECT pg_temp.check((SELECT ai_monthly_limit = 50 FROM plans WHERE id = 'trial')
                     AND (SELECT ai_monthly_limit IS NULL FROM plans WHERE id = 'internal'),
                     'plan AI limits seeded (trial 50, internal unlimited)');

SET ROLE authenticated;
SELECT pg_temp.login('c1000000-0000-0000-0000-000000000001');
INSERT INTO leads (owner_id, lead_name, unified_phone) VALUES ('c1000000-0000-0000-0000-000000000001', 'X lead', '+20777') RETURNING id AS lx \gset
SELECT set_config('t.lx', :'lx', false);
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
INSERT INTO leads (owner_id, lead_name, unified_phone) VALUES ('d1000000-0000-0000-0000-000000000001', 'Y lead', '+20888') RETURNING id AS ly \gset
SELECT set_config('t.ly', :'ly', false);

-- ---------------------------------------------------------------------------
-- Quota
-- ---------------------------------------------------------------------------
SELECT pg_temp.login('c1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT used = 0 AND monthly_limit = 50 FROM get_my_ai_usage()), 'new workspace: 0 of 50 used');
SELECT pg_temp.check((SELECT allowed AND used = 1 AND monthly_limit = 50 FROM ai_consume()), 'first AI request is allowed and counted');
SELECT ai_record_tokens(120, 40);
SELECT pg_temp.refused($$SELECT * FROM ai_usage$$, 'users cannot read ai_usage directly');
SELECT pg_temp.refused($$UPDATE ai_usage SET requests = 0$$, 'users cannot reset their usage');
RESET ROLE;
SELECT pg_temp.check((SELECT prompt_tokens = 120 AND output_tokens = 40 FROM ai_usage WHERE tenant_id = :'tx'),
                     'token counts recorded for the right workspace');
-- Put X at 49 of 50
UPDATE ai_usage SET requests = 49 WHERE tenant_id = :'tx';
SET ROLE authenticated;
SELECT pg_temp.login('c1000000-0000-0000-0000-000000000002');   -- a rep of X shares the workspace quota
SELECT pg_temp.check((SELECT allowed AND used = 50 FROM ai_consume()), 'request #50 allowed');
SELECT pg_temp.check((SELECT NOT allowed AND used = 50 AND monthly_limit = 50 FROM ai_consume()), 'request #51 refused (limit reached), not counted');
SELECT ai_refund();
SELECT pg_temp.check((SELECT used = 49 FROM get_my_ai_usage()), 'refund gives one request back');
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT allowed AND used = 1 FROM ai_consume()), 'another workspace has its own counter');
RESET ROLE;

-- Locked workspace (expired trial) cannot use AI
UPDATE tenants SET trial_ends_at = NOW() - INTERVAL '1 minute' WHERE id = :'ty';
SET ROLE authenticated;
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused($$SELECT * FROM ai_consume()$$, 'locked workspace cannot consume AI');
RESET ROLE;
UPDATE tenants SET trial_ends_at = NOW() + INTERVAL '14 days' WHERE id = :'ty';

-- Unlimited plan and disabled plan
UPDATE tenants SET plan = 'internal', status = 'active' WHERE id = :'ty';
SET ROLE authenticated;
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT allowed AND monthly_limit IS NULL FROM ai_consume()), 'unlimited plan: allowed, no limit');
RESET ROLE;
UPDATE plans SET ai_monthly_limit = 0 WHERE id = 'internal';
SET ROLE authenticated;
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT NOT allowed FROM ai_consume()), 'limit 0 disables AI');
RESET ROLE;
UPDATE plans SET ai_monthly_limit = NULL WHERE id = 'internal';

-- ---------------------------------------------------------------------------
-- Insights
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT pg_temp.login('c1000000-0000-0000-0000-000000000001');
INSERT INTO lead_ai_insights (lead_id, summary, interest, created_by, tenant_id)
VALUES (current_setting('t.lx')::uuid, 'عميل مهتم', 'hot', 'c1000000-0000-0000-0000-000000000001', current_setting('t.ty')::uuid);
RESET ROLE;
SELECT pg_temp.check((SELECT tenant_id = :'tx' FROM lead_ai_insights WHERE lead_id = :'lx'),
                     'insight tenant comes from the lead (client tenant_id ignored)');
SET ROLE authenticated;
SELECT pg_temp.check((SELECT count(*) = 1 FROM lead_ai_insights), 'owner sees the insight of their lead');
SELECT pg_temp.refused($$INSERT INTO lead_ai_insights (lead_id, summary, interest, created_by)
                         VALUES (current_setting('t.ly')::uuid, 'x', 'hot', 'c1000000-0000-0000-0000-000000000001')$$,
                       'cannot write an insight on another workspace''s lead');
SELECT pg_temp.refused($$INSERT INTO lead_ai_insights (lead_id, summary, interest, created_by)
                         VALUES (current_setting('t.lx')::uuid, 'x', 'hot', 'c1000000-0000-0000-0000-000000000002')$$,
                       'cannot create an insight in someone else''s name');
SELECT pg_temp.refused($$INSERT INTO lead_ai_insights (lead_id, summary, interest, created_by)
                         VALUES (current_setting('t.lx')::uuid, 'x', 'super-hot', 'c1000000-0000-0000-0000-000000000001')$$,
                       'interest must be hot / warm / cold');
SELECT pg_temp.refused($$UPDATE lead_ai_insights SET summary = 'changed'$$, 'insights cannot be edited');
SELECT pg_temp.refused($$DELETE FROM lead_ai_insights$$, 'users cannot delete insights');
SELECT pg_temp.login('d1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM lead_ai_insights), 'another workspace sees no insights');
-- Rep X without access to the owner's lead sees nothing (leads RLS applies)
SELECT pg_temp.login('c1000000-0000-0000-0000-000000000002');
SELECT pg_temp.check((SELECT count(*) = (SELECT count(*) FROM leads WHERE id = current_setting('t.lx')::uuid) FROM lead_ai_insights),
                     'insight visibility follows lead visibility');
RESET ROLE;

-- Deleting the lead removes its insights
DELETE FROM leads WHERE id = :'lx';
SELECT pg_temp.check((SELECT count(*) = 0 FROM lead_ai_insights WHERE lead_id = :'lx'), 'insights go with the lead');

\echo 'ALL AI TESTS PASSED'
