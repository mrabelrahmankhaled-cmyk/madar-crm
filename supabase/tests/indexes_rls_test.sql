-- =============================================================================
--  20260109000001: audit actions, indexes, RLS initPlan rewrite.
--  (Policy behaviour itself is covered by the other suites, which still pass.)
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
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

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('5d000000-0000-0000-0000-000000000001', 'owner@idx.test', '{"full_name":"Owner I","company_name":"Idx Co"}');
SELECT tenant_id AS ti FROM profiles WHERE id = '5d000000-0000-0000-0000-000000000001' \gset

-- 1. Every action the app writes is accepted; anything else is still refused
INSERT INTO audit_logs (tenant_id, user_id, action, entity, entity_id, details)
SELECT :'ti', '5d000000-0000-0000-0000-000000000001', a, 'leads', gen_random_uuid(), '{}'
  FROM unnest(ARRAY['INSERT','UPDATE','DELETE','CREATE','IMPORT','EXPORT','LOGIN','LOGOUT',
                    'PHONE_CALL','WHATSAPP_CHAT','RESTORE','MASS_TRANSFER','PERMANENT_DELETE']) a;
SELECT pg_temp.check((SELECT count(*) FROM audit_logs WHERE tenant_id = :'ti') = 13, 'all 13 app actions accepted by audit_logs');
SELECT pg_temp.refused(format($$INSERT INTO audit_logs (tenant_id, user_id, action, entity, entity_id) VALUES (%L, '5d000000-0000-0000-0000-000000000001', 'DROP_EVERYTHING', 'x', gen_random_uuid())$$, :'ti'),
  'unknown action still refused');
SELECT pg_temp.check((SELECT convalidated FROM pg_constraint WHERE conname = 'audit_logs_action_check'), 'constraint is validated (existing rows checked)');

-- 2. Indexes
SELECT pg_temp.check((SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
  'idx_leads_lead_name_trgm', 'idx_leads_unified_phone_trgm', 'idx_leads_tenant_created_active',
  'idx_lead_tasks_owner_open_due', 'idx_profiles_team_id', 'idx_audit_logs_tenant_user_action_created')) = 6, 'all 6 new indexes exist');
SELECT pg_temp.check((SELECT indexdef LIKE '%gin_trgm_ops%' FROM pg_indexes WHERE indexname = 'idx_leads_unified_phone_trgm'), 'phone index is a trigram GIN index');
SELECT pg_temp.check((SELECT indexdef LIKE '%WHERE (deleted_at IS NULL)%' FROM pg_indexes WHERE indexname = 'idx_leads_tenant_created_active'), 'list index skips the recycle bin');

-- 3. RLS: no per-row current_user_role() / auth.uid() left on the 5 tables, nothing double-wrapped
SELECT pg_temp.check((SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
   AND tablename IN ('lead_notes','lead_tasks','audit_logs','call_logs','profiles')
   AND (coalesce(qual,'') || coalesce(with_check,'')) ~ '(?<!SELECT )(current_user_role|auth\.uid)\(\)') = 0,
  'every current_user_role()/auth.uid() on the 5 tables is wrapped in (SELECT ...)');
SELECT pg_temp.check((SELECT count(*) FROM pg_policies WHERE (coalesce(qual,'') || coalesce(with_check,'')) LIKE '%SELECT ( SELECT%') = 0,
  'no policy expression is double-wrapped');
SELECT pg_temp.check((SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
   AND tablename IN ('lead_notes','lead_tasks','audit_logs','call_logs','profiles')) >= 20,
  'no policy was dropped by the rewrite');

-- 4. Re-running the migration changes nothing
SELECT md5(string_agg(policyname || coalesce(qual,'') || coalesce(with_check,''), '|' ORDER BY tablename, policyname)) AS before_hash
  FROM pg_policies WHERE schemaname = 'public' \gset
\i migrations/20260109000001_audit_actions_indexes_rls.sql
SELECT pg_temp.check((SELECT md5(string_agg(policyname || coalesce(qual,'') || coalesce(with_check,''), '|' ORDER BY tablename, policyname))
                        FROM pg_policies WHERE schemaname = 'public') = :'before_hash', 'migration is idempotent');
\echo ALL INDEX/RLS TESTS PASSED
