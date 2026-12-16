-- =============================================================================
--  W1: migration 20260111000001 (WhatsApp Meta credentials)
--  Credentials are unreadable for anon / authenticated (including the
--  workspace owner / ADMIN and WhatsApp admins); only service_role can use them.
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
CREATE OR REPLACE FUNCTION pg_temp.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false),
           set_config('request.jwt.claim.role', CASE WHEN p_uid IS NULL THEN '' ELSE 'authenticated' END, false);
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

-- ── Setup: workspace W (owner = ADMIN) with a WhatsApp admin, workspace O ───
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('7e000000-0000-0000-0000-000000000001', 'owner@wa.test', '{"full_name":"Owner W","company_name":"WA Co"}'),
  ('7e000000-0000-0000-0000-000000000002', 'owner@wa-other.test', '{"full_name":"Owner O","company_name":"Other WA"}');
SELECT tenant_id AS w FROM profiles WHERE id = '7e000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS o FROM profiles WHERE id = '7e000000-0000-0000-0000-000000000002' \gset
SELECT id AS rep_role FROM roles WHERE tenant_id = :'w' AND name = 'موظفة مبيعات' \gset
INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('7e000000-0000-0000-0000-0000000000a1', 'waadmin@wa.test', json_build_object('tenant_id', :'w', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"WA Admin"}');
INSERT INTO user_permissions (user_id, permission_id, is_granted, tenant_id)
SELECT '7e000000-0000-0000-0000-0000000000a1', id, true, :'w' FROM permissions WHERE name = 'manage_whatsapp';

UPDATE tenants SET whatsapp_addon_enabled = true, max_whatsapp_numbers = 5 WHERE id IN (:'w', :'o');  -- W4 add-on
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, waba_id, tenant_id) VALUES
  ('7e0000aa-0000-0000-0000-000000000001', 'Sales', '100200300', '900800700', :'w'),
  ('7e0000aa-0000-0000-0000-000000000002', 'Other', '100200399', '900800799', :'o');
INSERT INTO phone_account_credentials (phone_account_id, tenant_id, access_token_enc, access_token_hint, app_secret_enc, app_secret_hint, verify_token_enc) VALUES
  ('7e0000aa-0000-0000-0000-000000000001', :'w', 'v1:aXY=:dGFn:Y3Q=', 'EAA•••9x2a', 'v1:aXY=:dGFn:Y3Q=', '•••beef', 'v1:aXY=:dGFn:Y3Q=');

-- ── Schema ──────────────────────────────────────────────────────────────────
SELECT pg_temp.check((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.phone_account_credentials'::regclass), 'RLS is enabled on phone_account_credentials');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'phone_account_credentials' AND permissive = 'PERMISSIVE'),
                     'no permissive policy on credentials (nothing can be granted through RLS)');
SELECT pg_temp.check(NOT has_table_privilege('authenticated', 'public.phone_account_credentials', 'SELECT')
                 AND NOT has_table_privilege('authenticated', 'public.phone_account_credentials', 'INSERT')
                 AND NOT has_table_privilege('authenticated', 'public.phone_account_credentials', 'UPDATE')
                 AND NOT has_table_privilege('authenticated', 'public.phone_account_credentials', 'DELETE'),
                     'authenticated has no table privileges on credentials');
SELECT pg_temp.check(NOT has_table_privilege('anon', 'public.phone_account_credentials', 'SELECT')
                 AND NOT has_table_privilege('anon', 'public.phone_account_credentials', 'INSERT'),
                     'anon has no table privileges on credentials');
SELECT pg_temp.check(NOT has_column_privilege('authenticated', 'public.phone_account_credentials', 'access_token_enc', 'SELECT'),
                     'authenticated cannot select the token column');
SELECT pg_temp.check(has_table_privilege('service_role', 'public.phone_account_credentials', 'SELECT'), 'service_role can read credentials');
SELECT pg_temp.check((SELECT auto_create_lead = false AND webhook_subscribed = false AND webhook_verified_at IS NULL AND status = 'pending'
                      FROM phone_accounts WHERE id = '7e0000aa-0000-0000-0000-000000000001'),
                     'new number: auto_create_lead off, webhook not set, status pending');
SELECT pg_temp.check((SELECT phone_number IS NULL FROM phone_accounts WHERE id = '7e0000aa-0000-0000-0000-000000000001'),
                     'phone_number can stay empty until Meta returns it');

-- ── Signed-in users (ADMIN owner, WhatsApp admin) ───────────────────────────
SET ROLE authenticated;
SELECT pg_temp.login('7e000000-0000-0000-0000-000000000001');
SELECT pg_temp.check(is_wa_super_admin(), 'setup: owner is a WhatsApp admin (legacy ADMIN)');
SELECT pg_temp.refused('SELECT * FROM phone_account_credentials', 'ADMIN owner cannot read credentials');
SELECT pg_temp.refused('SELECT access_token_hint FROM phone_account_credentials', 'ADMIN owner cannot read even the hint column');
SELECT pg_temp.refused($$UPDATE phone_account_credentials SET access_token_enc = 'v1:x' $$, 'ADMIN owner cannot overwrite credentials');
SELECT pg_temp.refused($$INSERT INTO phone_account_credentials (phone_account_id, tenant_id, verify_token_enc)
                         VALUES ('7e0000aa-0000-0000-0000-000000000001', current_tenant_id(), 'v1:x')$$, 'ADMIN owner cannot insert credentials');
SELECT pg_temp.refused('DELETE FROM phone_account_credentials', 'ADMIN owner cannot delete credentials');
SELECT pg_temp.check((SELECT count(*) FROM phone_accounts WHERE id = '7e0000aa-0000-0000-0000-000000000001') = 1,
                     'ADMIN owner still sees the number itself (phone_accounts)');
SELECT pg_temp.check((SELECT count(*) FROM phone_accounts WHERE id = '7e0000aa-0000-0000-0000-000000000002') = 0,
                     'ADMIN owner does not see another workspace''s number');

SELECT pg_temp.login('7e000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.check(is_wa_super_admin(), 'setup: manage_whatsapp user is a WhatsApp admin');
SELECT pg_temp.refused('SELECT * FROM phone_account_credentials', 'WhatsApp admin cannot read credentials');
RESET ROLE;

SET ROLE anon;
SELECT pg_temp.login(NULL);
SELECT pg_temp.refused('SELECT * FROM phone_account_credentials', 'anon cannot read credentials');
RESET ROLE;

-- ── Service role ────────────────────────────────────────────────────────────
SET ROLE service_role;
SELECT pg_temp.check((SELECT access_token_hint FROM phone_account_credentials
                      WHERE phone_account_id = '7e0000aa-0000-0000-0000-000000000001') = 'EAA•••9x2a', 'service_role reads credentials');
SELECT pg_temp.refused($$INSERT INTO phone_account_credentials (phone_account_id, tenant_id, verify_token_enc)
                         VALUES ('7e0000aa-0000-0000-0000-000000000002', '$$ || :'w' || $$', 'v1:x')$$,
                       'credentials cannot point at another workspace''s number');
SELECT pg_temp.refused($$INSERT INTO phone_account_credentials (phone_account_id, tenant_id, verify_token_enc)
                         VALUES ('7e0000aa-0000-0000-0000-000000000002', '$$ || :'o' || $$', 'plain-text-token')$$,
                       'unencrypted values are rejected (must be v1:...)');
RESET ROLE;

DELETE FROM phone_accounts WHERE id = '7e0000aa-0000-0000-0000-000000000001';
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM phone_account_credentials WHERE phone_account_id = '7e0000aa-0000-0000-0000-000000000001'),
                     'deleting a number deletes its credentials');

\i migrations/20260111000001_whatsapp_meta_credentials.sql
SELECT pg_temp.check(true, 'migration re-runs cleanly');

\echo ALL WHATSAPP CREDENTIAL TESTS PASSED
