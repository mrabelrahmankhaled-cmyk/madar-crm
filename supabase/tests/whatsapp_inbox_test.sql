-- =============================================================================
--  W3: migration 20260113000001 (inbox permissions, scoped RLS, outbound helpers)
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
CREATE OR REPLACE FUNCTION pg_temp.seen() RETURNS text LANGUAGE sql AS $$
    SELECT coalesce(string_agg(contact_name, ',' ORDER BY contact_name), '') FROM chats;
$$;
CREATE OR REPLACE FUNCTION pg_temp.seen_msgs() RETURNS text LANGUAGE sql AS $$
    SELECT coalesce(string_agg(text_body, ',' ORDER BY text_body), '') FROM messages;
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('9b000000-0000-0000-0000-000000000001', 'ceo@inbox.test', '{"full_name":"CEO","company_name":"Inbox Co"}'),
  ('9b000000-0000-0000-0000-000000000002', 'ceo@inbox-other.test', '{"full_name":"Other CEO","company_name":"Other Inbox"}');
SELECT tenant_id AS t  FROM profiles WHERE id = '9b000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS t2 FROM profiles WHERE id = '9b000000-0000-0000-0000-000000000002' \gset
UPDATE tenants SET seat_limit_override = 20 WHERE id = :'t';
SELECT id AS rep_role  FROM roles WHERE tenant_id = :'t' AND name = 'موظفة مبيعات' \gset
SELECT id AS lead_role FROM roles WHERE tenant_id = :'t' AND name = 'قائد فريق' \gset
SELECT id AS vice_role FROM roles WHERE tenant_id = :'t' AND name = 'نائبة الرئيس التنفيذي' \gset
SELECT id AS hr_role   FROM roles WHERE tenant_id = :'t' AND name = 'مسؤولة الموارد البشرية' \gset
SELECT id AS ceo_role  FROM roles WHERE tenant_id = :'t' AND name = 'الرئيس التنفيذي' \gset

INSERT INTO companies (id, name, tenant_id) VALUES ('9b0000c0-0000-0000-0000-000000000001', 'Co', :'t');
INSERT INTO countries (id, company_id, name, code, tenant_id) VALUES ('9b0000c1-0000-0000-0000-000000000001', '9b0000c0-0000-0000-0000-000000000001', 'SA', 'SA', :'t');
INSERT INTO branches (id, country_id, name, tenant_id) VALUES ('9b0000b0-0000-0000-0000-000000000001', '9b0000c1-0000-0000-0000-000000000001', 'Riyadh', :'t');
INSERT INTO teams (id, branch_id, name, tenant_id) VALUES
  ('9b0000a0-0000-0000-0000-00000000000a', '9b0000b0-0000-0000-0000-000000000001', 'A', :'t'),
  ('9b0000a0-0000-0000-0000-00000000000b', '9b0000b0-0000-0000-0000-000000000001', 'B', :'t');

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('9b000000-0000-0000-0000-0000000000a1', 'la@inbox.test',   json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'lead_role')::jsonb, '{"full_name":"Leader A"}'),
  ('9b000000-0000-0000-0000-0000000000a2', 'ra@inbox.test',   json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep A"}'),
  ('9b000000-0000-0000-0000-0000000000b1', 'lb@inbox.test',   json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'lead_role')::jsonb, '{"full_name":"Leader B"}'),
  ('9b000000-0000-0000-0000-0000000000b2', 'rb@inbox.test',   json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep B"}'),
  ('9b000000-0000-0000-0000-0000000000c1', 'vice@inbox.test', json_build_object('tenant_id', :'t', 'role', 'SALES_SUPERVISOR', 'dynamic_role_id', :'vice_role')::jsonb, '{"full_name":"Vice"}'),
  ('9b000000-0000-0000-0000-0000000000d1', 'hr@inbox.test',   json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'hr_role')::jsonb, '{"full_name":"HR"}'),
  ('9b000000-0000-0000-0000-0000000000e1', 'mon@inbox.test',  json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'hr_role')::jsonb, '{"full_name":"Monitor"}');
UPDATE profiles SET team_id = '9b0000a0-0000-0000-0000-00000000000a' WHERE id IN ('9b000000-0000-0000-0000-0000000000a1', '9b000000-0000-0000-0000-0000000000a2');
UPDATE profiles SET team_id = '9b0000a0-0000-0000-0000-00000000000b' WHERE id IN ('9b000000-0000-0000-0000-0000000000b1', '9b000000-0000-0000-0000-0000000000b2');

UPDATE tenants SET whatsapp_addon_enabled = true, max_whatsapp_numbers = 5 WHERE id IN (:'t', :'t2');  -- W4 add-on
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, waba_id, tenant_id) VALUES
  ('9b0000aa-0000-0000-0000-000000000001', 'Sales', '700000001', '800000001', :'t'),
  ('9b0000aa-0000-0000-0000-000000000002', 'Other', '700000002', '800000002', :'t2');
INSERT INTO leads (id, owner_id, lead_name, unified_phone, tenant_id) VALUES
  ('9b00001e-0000-0000-0000-00000000000a', '9b000000-0000-0000-0000-0000000000a2', 'LA', '966500000001', :'t'),
  ('9b00001e-0000-0000-0000-00000000000b', '9b000000-0000-0000-0000-0000000000b2', 'LB', '966500000002', :'t');
INSERT INTO chats (id, tenant_id, phone_account_id, customer_phone, contact_name, lead_id, assigned_to) VALUES
  ('9b0000cc-0000-0000-0000-00000000000a', :'t', '9b0000aa-0000-0000-0000-000000000001', '966500000001', 'chatA', '9b00001e-0000-0000-0000-00000000000a', NULL),
  ('9b0000cc-0000-0000-0000-00000000000b', :'t', '9b0000aa-0000-0000-0000-000000000001', '966500000002', 'chatB', '9b00001e-0000-0000-0000-00000000000b', NULL),
  ('9b0000cc-0000-0000-0000-00000000000c', :'t', '9b0000aa-0000-0000-0000-000000000001', '966500000003', 'chatU', NULL, NULL),
  ('9b0000cc-0000-0000-0000-00000000000d', :'t', '9b0000aa-0000-0000-0000-000000000001', '966500000004', 'chatAssignedA', NULL, '9b000000-0000-0000-0000-0000000000a2'),
  ('9b0000cc-0000-0000-0000-00000000000e', :'t2', '9b0000aa-0000-0000-0000-000000000002', '966500000001', 'chatX', NULL, NULL);
INSERT INTO messages (tenant_id, chat_id, sender_type, text_body) VALUES
  (:'t', '9b0000cc-0000-0000-0000-00000000000a', 'customer', 'mA'),
  (:'t', '9b0000cc-0000-0000-0000-00000000000b', 'customer', 'mB'),
  (:'t', '9b0000cc-0000-0000-0000-00000000000c', 'customer', 'mU'),
  (:'t', '9b0000cc-0000-0000-0000-00000000000d', 'customer', 'mD'),
  (:'t2', '9b0000cc-0000-0000-0000-00000000000e', 'customer', 'mX');

-- ── Permissions seeded ─────────────────────────────────────────────────────
SELECT pg_temp.check((SELECT count(*) FROM permissions WHERE name IN ('view_whatsapp_chats', 'reply_whatsapp_chats')) = 2, 'view / reply permissions exist (once)');
CREATE OR REPLACE FUNCTION pg_temp.role_has(p_role uuid, p_perm text) RETURNS boolean LANGUAGE sql AS $$
    SELECT EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = p_role AND p.name = p_perm);
$$;
SELECT pg_temp.check(pg_temp.role_has(:'ceo_role', 'view_whatsapp_chats') AND pg_temp.role_has(:'ceo_role', 'reply_whatsapp_chats'), 'CEO role: view + reply');
SELECT pg_temp.check(pg_temp.role_has(:'lead_role', 'view_whatsapp_chats') AND pg_temp.role_has(:'lead_role', 'reply_whatsapp_chats'), 'team leader role: view + reply');
SELECT pg_temp.check(pg_temp.role_has(:'rep_role', 'view_whatsapp_chats') AND pg_temp.role_has(:'rep_role', 'reply_whatsapp_chats'), 'sales rep role: view + reply');
SELECT pg_temp.check(NOT pg_temp.role_has(:'hr_role', 'view_whatsapp_chats'), 'HR role: no WhatsApp access');
SELECT pg_temp.check(pg_temp.role_has((SELECT id FROM roles WHERE tenant_id = '00000000-0000-0000-0000-000000000000' AND name = 'قائد فريق'), 'reply_whatsapp_chats'),
                     'template workspace seeded too (new workspaces inherit it)');

-- ── Visibility (Team A vs Team B) ──────────────────────────────────────────
SET ROLE authenticated;
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA', 'team A leader: team A chats (lead owner or assignee in team), not B, not unlinked');
SELECT pg_temp.check(pg_temp.seen_msgs() = 'mA,mD', 'team A leader: messages of visible chats only');
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000b1');
SELECT pg_temp.check(pg_temp.seen() = 'chatB', 'team B leader: team B chats only');
SELECT pg_temp.check(pg_temp.seen_msgs() = 'mB', 'team B leader: team B messages only');
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000a2');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA', 'rep A: own lead chat + chat assigned to them');
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.check(pg_temp.seen() = 'chatB', 'rep B: own lead chat only');
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000c1');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA,chatB,chatU', 'company-wide role (scope ALL): every chat incl. unlinked');
SELECT pg_temp.login('9b000000-0000-0000-0000-000000000001');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA,chatB,chatU' AND pg_temp.seen_msgs() = 'mA,mB,mD,mU', 'CEO / WhatsApp admin: everything in the workspace, nothing of others');
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000d1');
SELECT pg_temp.check(pg_temp.seen() = '' AND pg_temp.seen_msgs() = '', 'role without view_whatsapp_chats: nothing');
SELECT pg_temp.login('9b000000-0000-0000-0000-000000000002');
SELECT pg_temp.check(pg_temp.seen() = 'chatX', 'other workspace: only its own chat');
RESET ROLE;

-- Explicit per-number access grant still works
INSERT INTO user_access (user_id, phone_account_id, access_role, tenant_id)
VALUES ('9b000000-0000-0000-0000-0000000000e1', '9b0000aa-0000-0000-0000-000000000001', 'monitor', :'t');
SET ROLE authenticated;
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000e1');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA,chatB,chatU', 'user_access grant on the number: its chats are visible');
RESET ROLE;

-- Reply permission (checked by the server) is separate from view
DELETE FROM role_permissions WHERE role_id = :'rep_role' AND permission_id = (SELECT id FROM permissions WHERE name = 'reply_whatsapp_chats');
SET ROLE authenticated;
SELECT pg_temp.login('9b000000-0000-0000-0000-0000000000a2');
SELECT pg_temp.check(has_permission('view_whatsapp_chats') AND NOT has_permission('reply_whatsapp_chats'), 'view without reply is possible per role');
SELECT pg_temp.check(pg_temp.seen() = 'chatA,chatAssignedA', 'view-only rep still sees their chats');
RESET ROLE;

-- ── Browsers cannot write chats / messages ────────────────────────────────
SET ROLE authenticated;
SELECT pg_temp.login('9b000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused($$INSERT INTO messages (tenant_id, chat_id, sender_type, text_body) VALUES (current_tenant_id(), '9b0000cc-0000-0000-0000-00000000000a', 'agent', 'x')$$, 'ADMIN cannot insert messages from the browser');
SELECT pg_temp.refused($$UPDATE messages SET text_body = 'x'$$, 'ADMIN cannot edit messages');
SELECT pg_temp.refused($$DELETE FROM messages$$, 'ADMIN cannot delete messages');
SELECT pg_temp.refused($$UPDATE chats SET assigned_to = auth.uid()$$, 'ADMIN cannot update chats directly (assignment goes through the server)');
SELECT pg_temp.refused($$INSERT INTO chats (tenant_id, phone_account_id, customer_phone) VALUES (current_tenant_id(), '9b0000aa-0000-0000-0000-000000000001', '1')$$, 'ADMIN cannot create chats');
RESET ROLE;

-- ── Outbound helpers ───────────────────────────────────────────────────────
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.wa_queue_outbound(uuid, uuid, uuid, text, text, text, text, text, bigint, text, jsonb, text)', 'EXECUTE')
                 AND NOT has_function_privilege('authenticated', 'public.wa_mark_sent(uuid, uuid, text)', 'EXECUTE')
                 AND NOT has_table_privilege('authenticated', 'public.wa_status_buffer', 'SELECT'),
                     'outbound helpers and status buffer: service role only');
SELECT wa_queue_outbound(:'t', '9b0000cc-0000-0000-0000-00000000000a', '9b000000-0000-0000-0000-0000000000a2', 'text', 'hello out', NULL, NULL, NULL, NULL, NULL, '{}', 'hello out') AS m1 \gset
SELECT pg_temp.check((SELECT delivery_status = 'pending' AND sender_type = 'agent' AND sent_by_user_id = '9b000000-0000-0000-0000-0000000000a2' AND wa_message_id IS NULL
                      FROM messages WHERE id = :'m1'), 'queued message: pending, agent, sent_by = user, before Meta is called');
SELECT pg_temp.check((SELECT last_message_preview = 'hello out' FROM chats WHERE id = '9b0000cc-0000-0000-0000-00000000000a'), 'queued message updates the chat preview');
SELECT pg_temp.refused(format($$SELECT wa_queue_outbound(%L, '9b0000cc-0000-0000-0000-00000000000e', NULL, 'text', 'x', NULL, NULL, NULL, NULL, NULL, '{}', 'x')$$, :'t'), 'cannot queue into another workspace''s chat');
SELECT pg_temp.refused(format($$SELECT wa_queue_outbound(%L, '9b0000cc-0000-0000-0000-00000000000a', '9b000000-0000-0000-0000-000000000002', 'text', 'x', NULL, NULL, NULL, NULL, NULL, '{}', 'x')$$, :'t'), 'sender from another workspace refused');

-- Webhook statuses arrive BEFORE our send request stored the wamid
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.FAST', 'delivered', '2026-12-16 12:00:01+00'), 'early status for unknown wamid: not applied yet');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.FAST', 'read', '2026-12-16 12:00:02+00')
                 AND NOT wa_apply_status(:'t', 'wamid.FAST', 'sent', '2026-12-16 12:00:00+00'), 'buffer keeps the most advanced status');
SELECT pg_temp.check((SELECT status FROM wa_status_buffer WHERE wa_message_id = 'wamid.FAST') = 'read', 'buffered: read');
SELECT pg_temp.check(wa_mark_sent(:'t', :'m1', 'wamid.FAST') = 'read', 'mark sent applies the buffered status -> read');
SELECT pg_temp.check((SELECT wa_message_id = 'wamid.FAST' AND delivery_status = 'read' FROM messages WHERE id = :'m1')
                 AND NOT EXISTS (SELECT 1 FROM wa_status_buffer WHERE wa_message_id = 'wamid.FAST'), 'wamid stored, buffer cleared');

SELECT wa_queue_outbound(:'t', '9b0000cc-0000-0000-0000-00000000000a', NULL, 'text', 'second', NULL, NULL, NULL, NULL, NULL, '{}', 'second') AS m2 \gset
SELECT pg_temp.check(wa_mark_sent(:'t', :'m2', 'wamid.NORMAL') = 'sent', 'normal path: pending -> sent');
SELECT pg_temp.check(wa_apply_status(:'t', 'wamid.NORMAL', 'delivered', now()), 'later webhook applies directly');
SELECT pg_temp.check(wa_mark_sent(:'t', :'m2', 'wamid.OTHER') = 'delivered'
                 AND (SELECT wa_message_id FROM messages WHERE id = :'m2') = 'wamid.NORMAL', 'mark sent twice: wamid / status not overwritten');
SELECT pg_temp.check(wa_mark_sent(:'t2', :'m1', 'wamid.HIJACK') IS NULL, 'another workspace cannot mark our message');
SELECT pg_temp.check(NOT wa_apply_status(:'t2', 'wamid.FAST', 'failed', now()) AND NOT EXISTS (SELECT 1 FROM wa_status_buffer WHERE wa_message_id = 'wamid.FAST'),
                     'status of an existing wamid from another workspace: neither applied nor buffered');

-- Re-run check rolled back: a later migration replaces wa_apply_status.
BEGIN;
\i migrations/20260113000001_whatsapp_inbox.sql
SELECT pg_temp.check((SELECT count(*) FROM permissions WHERE name IN ('view_whatsapp_chats', 'reply_whatsapp_chats')) = 2, 'migration re-runs cleanly (no duplicate permissions)');
ROLLBACK;

\echo ALL WHATSAPP INBOX TESTS PASSED
