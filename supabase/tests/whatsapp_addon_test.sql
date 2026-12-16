-- =============================================================================
--  W4: migration 20260114000001 (WhatsApp add-on, number limit, buffer pruning,
--  legacy tables removed)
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
CREATE OR REPLACE FUNCTION pg_temp.refused(p_sql text, msg text, p_expect text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF p_expect IS NOT NULL AND position(p_expect IN SQLERRM) = 0 THEN
            RAISE EXCEPTION 'FAIL: % (refused for another reason: %)', msg, SQLERRM;
        END IF;
        RAISE NOTICE 'pass: % (refused: %)', msg, left(SQLERRM, 60);
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', msg;
END $$;

-- ── Setup: workspace W, platform admin P ────────────────────────────────────
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('ad000000-0000-0000-0000-000000000001', 'owner@addon.test', '{"full_name":"Owner Addon","company_name":"Addon Co"}'),
  ('ad000000-0000-0000-0000-000000000002', 'platform@addon.test', '{"full_name":"Platform Boss","company_name":"Madar HQ"}');
SELECT tenant_id AS w FROM profiles WHERE id = 'ad000000-0000-0000-0000-000000000001' \gset
INSERT INTO platform_admins (user_id) VALUES ('ad000000-0000-0000-0000-000000000002');

-- ── Schema ──────────────────────────────────────────────────────────────────
SELECT pg_temp.check((SELECT NOT whatsapp_addon_enabled AND max_whatsapp_numbers = 1 FROM tenants WHERE id = :'w'), 'new workspace: add-on off, limit 1');
SELECT pg_temp.refused(format($$UPDATE tenants SET max_whatsapp_numbers = -1 WHERE id = %L$$, :'w'), 'limit cannot be negative', 'tenants_max_whatsapp_numbers_check');
SELECT pg_temp.check(to_regclass('public.wa_accounts') IS NULL AND to_regclass('public.wa_conversations') IS NULL AND to_regclass('public.wa_messages') IS NULL,
                     'legacy wa_accounts / wa_conversations / wa_messages dropped');
SELECT pg_temp.check(to_regtype('public.wa_message_status') IS NULL AND to_regprocedure('public.increment_chat_unread(uuid)') IS NULL,
                     'legacy enum types and increment_chat_unread() dropped');

-- ── Workspace cannot switch the add-on itself ──────────────────────────────
SET ROLE authenticated;
SELECT pg_temp.login('ad000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused(format($$UPDATE tenants SET whatsapp_addon_enabled = true WHERE id = %L$$, :'w'), 'workspace owner cannot enable the add-on (no UPDATE on tenants)');
SELECT pg_temp.refused(format($$SELECT admin_set_whatsapp_addon(%L, true, 5)$$, :'w'), 'workspace owner cannot call the platform function', 'platform admin only');
SELECT pg_temp.check((my_whatsapp_addon()->>'enabled')::boolean = false AND (my_whatsapp_addon()->>'max_numbers')::int = 1, 'my_whatsapp_addon(): off, limit 1');
-- Disabled: no number can be added (even by a WhatsApp admin through the service role, see below)
RESET ROLE;
SELECT pg_temp.refused(format($$INSERT INTO phone_accounts (display_name, meta_phone_number_id, tenant_id) VALUES ('x', '600000001', %L)$$, :'w'),
                       'add-on off: adding a number is refused by the database', 'WA_ADDON_DISABLED');

-- ── Platform admin enables it (audited) ────────────────────────────────────
SET ROLE authenticated;
SELECT pg_temp.login('ad000000-0000-0000-0000-000000000002');
SELECT admin_set_whatsapp_addon(:'w', true, 2);
RESET ROLE;
SELECT pg_temp.check((SELECT whatsapp_addon_enabled AND max_whatsapp_numbers = 2 FROM tenants WHERE id = :'w'), 'platform admin enabled the add-on with limit 2');
SELECT pg_temp.check(EXISTS (SELECT 1 FROM platform_audit_log WHERE tenant_id = :'w' AND action = 'set_whatsapp_addon'
                             AND details->'to'->>'max_numbers' = '2' AND actor_id = 'ad000000-0000-0000-0000-000000000002'), 'logged in platform_audit_log');
SELECT pg_temp.check(EXISTS (SELECT 1 FROM sys_audit_logs WHERE tenant_id = :'w' AND table_name = 'tenants' AND record_id = :'w'
                             AND new_data->>'whatsapp_addon_enabled' = 'true' AND old_data->>'whatsapp_addon_enabled' = 'false'
                             AND user_name LIKE 'مدير المنصة%'), 'logged in the workspace''s sys_audit_logs');
SET ROLE authenticated;
SELECT pg_temp.login('ad000000-0000-0000-0000-000000000002');
SELECT pg_temp.check((SELECT whatsapp_addon_enabled AND max_whatsapp_numbers = 2 AND whatsapp_numbers_used = 0 FROM admin_list_tenants() WHERE id = :'w'),
                     'admin_list_tenants shows add-on, limit and numbers used');
SELECT pg_temp.refused(format($$SELECT admin_set_whatsapp_addon(%L, true, 101)$$, :'w'), 'limit above 100 refused', 'max numbers');
RESET ROLE;

-- ── Number limit ───────────────────────────────────────────────────────────
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, tenant_id) VALUES ('ad0000aa-0000-0000-0000-000000000001', 'n1', '600000001', :'w');
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, tenant_id) VALUES ('ad0000aa-0000-0000-0000-000000000002', 'n2', '600000002', :'w');
SELECT pg_temp.check(true, 'two numbers allowed with limit 2');
SELECT pg_temp.refused(format($$INSERT INTO phone_accounts (display_name, meta_phone_number_id, tenant_id) VALUES ('n3', '600000003', %L)$$, :'w'),
                       'third number refused (limit 2)', 'WA_NUMBER_LIMIT');
UPDATE phone_accounts SET is_deleted = true, meta_phone_number_id = NULL WHERE id = 'ad0000aa-0000-0000-0000-000000000002';
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, tenant_id) VALUES ('ad0000aa-0000-0000-0000-000000000003', 'n3', '600000003', :'w');
SELECT pg_temp.check(true, 'removing a number frees a slot');
SELECT pg_temp.refused($$UPDATE phone_accounts SET is_deleted = false WHERE id = 'ad0000aa-0000-0000-0000-000000000002'$$,
                       'restoring a removed number counts against the limit', 'WA_NUMBER_LIMIT');
UPDATE phone_accounts SET display_name = 'renamed' WHERE id = 'ad0000aa-0000-0000-0000-000000000001';
SELECT pg_temp.check((SELECT display_name FROM phone_accounts WHERE id = 'ad0000aa-0000-0000-0000-000000000001') = 'renamed', 'editing an existing number is not blocked');
SET ROLE authenticated;
SELECT pg_temp.login('ad000000-0000-0000-0000-000000000002');
SELECT admin_set_whatsapp_addon(:'w', false, 2);
RESET ROLE;
UPDATE phone_accounts SET display_name = 'still editable' WHERE id = 'ad0000aa-0000-0000-0000-000000000001';
SELECT pg_temp.check((SELECT count(*) FROM phone_accounts WHERE tenant_id = :'w' AND NOT is_deleted) = 2, 'turning the add-on off keeps existing numbers (no data loss)');
SELECT pg_temp.refused(format($$INSERT INTO phone_accounts (display_name, meta_phone_number_id, tenant_id) VALUES ('n4', '600000004', %L)$$, :'w'),
                       'add-on off again: new numbers refused', 'WA_ADDON_DISABLED');
SET ROLE authenticated;
SELECT pg_temp.login('ad000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((my_whatsapp_addon()->>'used_numbers')::int = 2, 'my_whatsapp_addon(): used numbers counted');
RESET ROLE;

-- ── Status buffer pruning ──────────────────────────────────────────────────
INSERT INTO wa_status_buffer (wa_message_id, tenant_id, status, created_at) VALUES
  ('wamid.OLD1', :'w', 'delivered', now() - interval '25 hours'),
  ('wamid.OLD2', :'w', 'read', now() - interval '3 days'),
  ('wamid.FRESH', :'w', 'sent', now() - interval '1 hour');
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.wa_prune_status_buffer()', 'EXECUTE'), 'prune function: service role only');
SELECT wa_prune_status_buffer() AS pruned \gset
SELECT pg_temp.check(:pruned >= 2, 'prune reports the rows it removed');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM wa_status_buffer WHERE created_at < now() - interval '24 hours'), 'no unmatched status older than 24 hours remains');
SELECT pg_temp.check((SELECT string_agg(wa_message_id, ',') FROM wa_status_buffer WHERE tenant_id = :'w') = 'wamid.FRESH', 'recent unmatched status kept');
INSERT INTO wa_status_buffer (wa_message_id, tenant_id, status, created_at) VALUES ('wamid.OLD3', :'w', 'sent', now() - interval '30 hours');
SELECT wa_apply_status(:'w', 'wamid.NEWONE', 'sent', now());
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM wa_status_buffer WHERE wa_message_id = 'wamid.OLD3')
                 AND EXISTS (SELECT 1 FROM wa_status_buffer WHERE wa_message_id = 'wamid.NEWONE'), 'buffering a new status also prunes stale rows (24 h)');

-- ── Re-run (rolled back: later migrations may replace these functions) ────
BEGIN;
\i migrations/20260114000001_whatsapp_addon_cleanup.sql
SELECT pg_temp.check(true, 'migration re-runs cleanly');
ROLLBACK;

\echo ALL WHATSAPP ADDON TESTS PASSED
