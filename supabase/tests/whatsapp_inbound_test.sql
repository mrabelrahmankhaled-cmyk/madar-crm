-- =============================================================================
--  W2: migration 20260112000001 (inbound WhatsApp messages and statuses)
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
-- ingest helper: text message
CREATE OR REPLACE FUNCTION pg_temp.ingest(p_tenant uuid, p_acc uuid, p_wamid text, p_from text, p_name text, p_at timestamptz, p_text text)
RETURNS TABLE (message_id uuid, chat_id uuid, inserted boolean, lead_id text, lead_created boolean, media_url text)
LANGUAGE sql AS $$
    SELECT r.message_id, r.chat_id, r.inserted, coalesce(r.lead_id::text, ''), r.lead_created, coalesce(r.media_url, '')
    FROM wa_ingest_inbound_message(p_tenant, p_acc, p_wamid, p_from, p_name, p_at, 'text', p_text, NULL, NULL, '{}'::jsonb, p_text, NULL) r;
$$;

-- ── Setup ───────────────────────────────────────────────────────────────────
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('7f000000-0000-0000-0000-000000000001', 'owner@in.test', '{"full_name":"Owner In","company_name":"Inbound Co"}'),
  ('7f000000-0000-0000-0000-000000000002', 'owner@in-other.test', '{"full_name":"Owner X","company_name":"Other In"}');
SELECT tenant_id AS t  FROM profiles WHERE id = '7f000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS t2 FROM profiles WHERE id = '7f000000-0000-0000-0000-000000000002' \gset
SELECT id AS rep_role FROM roles WHERE tenant_id = :'t' AND name = 'موظفة مبيعات' \gset
INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('7f000000-0000-0000-0000-0000000000a1', 'rep@in.test', json_build_object('tenant_id', :'t', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role')::jsonb, '{"full_name":"Rep In"}');

UPDATE tenants SET whatsapp_addon_enabled = true, max_whatsapp_numbers = 5 WHERE id IN (:'t', :'t2');  -- W4 add-on
INSERT INTO phone_accounts (id, display_name, meta_phone_number_id, waba_id, tenant_id) VALUES
  ('7f0000aa-0000-0000-0000-000000000001', 'Manual', '500000001', '600000001', :'t'),
  ('7f0000aa-0000-0000-0000-000000000002', 'Ads',    '500000002', '600000001', :'t'),
  ('7f0000aa-0000-0000-0000-000000000003', 'Other',  '500000003', '600000003', :'t2');
UPDATE phone_accounts SET auto_create_lead = true, default_owner_id = '7f000000-0000-0000-0000-0000000000a1'
WHERE id = '7f0000aa-0000-0000-0000-000000000002';

INSERT INTO leads (id, owner_id, lead_name, unified_phone, tenant_id) VALUES
  ('7f00001e-0000-0000-0000-000000000001', '7f000000-0000-0000-0000-0000000000a1', 'Intl lead', '963932745657', :'t'),
  ('7f00001e-0000-0000-0000-000000000002', '7f000000-0000-0000-0000-0000000000a1', 'Local lead', '0551234567', :'t'),
  ('7f00001e-0000-0000-0000-000000000003', '7f000000-0000-0000-0000-000000000002', 'Other tenant', '966500000099', :'t2'),
  ('7f00001e-0000-0000-0000-000000000004', '7f000000-0000-0000-0000-0000000000a1', 'Dup A', '0512345678', :'t'),
  ('7f00001e-0000-0000-0000-000000000005', '7f000000-0000-0000-0000-0000000000a1', 'Dup B', '512345678', :'t'),
  ('7f00001e-0000-0000-0000-000000000006', '7f000000-0000-0000-0000-0000000000a1', 'Deleted', '201000000006', :'t');
UPDATE leads SET deleted_at = now() WHERE id = '7f00001e-0000-0000-0000-000000000006';

-- ── Schema & privileges ────────────────────────────────────────────────────
SELECT pg_temp.check(EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_wa_message_id_key' AND contype = 'u'), 'wamid is unique');
SELECT pg_temp.check((SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND
                      (table_name, column_name) IN (('chats','last_inbound_at'), ('messages','delivery_status_at'), ('phone_accounts','default_owner_id'))) = 3,
                     'new columns exist');
SELECT pg_temp.check(NOT has_function_privilege('authenticated', 'public.wa_ingest_inbound_message(uuid, uuid, text, text, text, timestamptz, text, text, text, text, jsonb, text, text)', 'EXECUTE')
                 AND NOT has_function_privilege('anon', 'public.wa_apply_status(uuid, text, text, timestamptz, jsonb)', 'EXECUTE')
                 AND NOT has_function_privilege('authenticated', 'public.wa_match_lead(uuid, text)', 'EXECUTE'),
                     'ingest / status / match functions are not callable by users');
SELECT pg_temp.check(has_function_privilege('service_role', 'public.wa_apply_status(uuid, text, text, timestamptz, jsonb)', 'EXECUTE'), 'service_role can call them');
SET ROLE authenticated;
SELECT pg_temp.login('7f000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused(format($$SELECT * FROM wa_ingest_inbound_message(%L, %L, 'wamid.x', '963', 'x', now(), 'text', 'x', NULL, NULL, '{}', 'x', NULL)$$,
                              :'t', '7f0000aa-0000-0000-0000-000000000001'), 'workspace owner cannot inject inbound messages');
RESET ROLE;

-- ── Lead matching ──────────────────────────────────────────────────────────
SELECT pg_temp.check(wa_match_lead(:'t', '963932745657') = '7f00001e-0000-0000-0000-000000000001', 'match: same international number');
SELECT pg_temp.check(wa_match_lead(:'t', '+963 932 745 657') = '7f00001e-0000-0000-0000-000000000001', 'match: with + and spaces');
SELECT pg_temp.check(wa_match_lead(:'t', '00963932745657') = '7f00001e-0000-0000-0000-000000000001', 'match: with 00 prefix');
SELECT pg_temp.check(wa_match_lead(:'t', '966551234567') = '7f00001e-0000-0000-0000-000000000002', 'match: lead saved as local 0551234567');
SELECT pg_temp.check(wa_match_lead(:'t', '966512345678') IS NULL, 'match: two local candidates -> ambiguous, no link');
SELECT pg_temp.check(wa_match_lead(:'t', '966500000099') IS NULL, 'match: another workspace''s lead is never matched');
SELECT pg_temp.check(wa_match_lead(:'t', '201000000006') IS NULL, 'match: deleted lead is not matched');
SELECT pg_temp.check(wa_match_lead(:'t', '1234') IS NULL, 'match: too short -> none');

-- ── Ingestion: unlinked chat (auto_create_lead = false) ────────────────────
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.A1', '966599999991', 'Stranger', '2026-12-16 10:00+00', 'hello') \gset r1_
SELECT pg_temp.check(:'r1_inserted'::boolean AND :'r1_lead_id' = '' AND NOT :'r1_lead_created'::boolean, 'unknown sender, auto off: message stored, chat unlinked, no lead');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM leads WHERE unified_phone = '966599999991'), 'auto off: no lead created');
SELECT pg_temp.check((SELECT unread_count = 1 AND last_inbound_at = '2026-12-16 10:00+00' AND last_message_preview = 'hello'
                        AND contact_name = 'Stranger' AND customer_phone = '966599999991' AND lead_id IS NULL
                      FROM chats WHERE id = :'r1_chat_id'), 'chat: unread 1, last_inbound_at, preview, contact name');

-- Retry of the same wamid: nothing changes
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.A1', '966599999991', 'Stranger', '2026-12-16 10:00+00', 'hello') \gset r1b_
SELECT pg_temp.check(NOT :'r1b_inserted'::boolean AND :'r1b_message_id' = :'r1_message_id', 'duplicate wamid: not inserted, same message returned');
SELECT pg_temp.check((SELECT count(*) FROM messages WHERE wa_message_id = 'wamid.A1') = 1
                 AND (SELECT unread_count FROM chats WHERE id = :'r1_chat_id') = 1, 'duplicate wamid: one message, unread not bumped twice');

-- Second message, then an OLDER one arriving late
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.A2', '966599999991', NULL, '2026-12-16 10:05+00', 'second') \gset
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.A0', '966599999991', NULL, '2026-12-16 09:55+00', 'late older') \gset
SELECT pg_temp.check((SELECT unread_count = 3 AND last_message_at = '2026-12-16 10:05+00' AND last_inbound_at = '2026-12-16 10:05+00'
                        AND last_message_preview = 'second' AND contact_name = 'Stranger'
                      FROM chats WHERE id = :'r1_chat_id'), 'late older message: counted, but window / preview keep the newest');

-- ── Ingestion: matched lead ────────────────────────────────────────────────
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.B1', '966551234567', 'Local', now(), 'hi') \gset r2_
SELECT pg_temp.check(:'r2_lead_id' = '7f00001e-0000-0000-0000-000000000002' AND NOT :'r2_lead_created'::boolean, 'known sender: chat linked to the existing lead');

-- A lead created later is linked on the next message
INSERT INTO leads (id, owner_id, lead_name, unified_phone, tenant_id) VALUES
  ('7f00001e-0000-0000-0000-000000000007', '7f000000-0000-0000-0000-0000000000a1', 'Converted', '966599999991', :'t');
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.A3', '966599999991', NULL, '2026-12-16 10:10+00', 'third') \gset r3_
SELECT pg_temp.check(:'r3_lead_id' = '7f00001e-0000-0000-0000-000000000007'
                 AND (SELECT lead_id FROM chats WHERE id = :'r1_chat_id') = '7f00001e-0000-0000-0000-000000000007', 'unlinked chat gets linked once the lead exists');

-- ── Ingestion: auto_create_lead = true ─────────────────────────────────────
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000002', 'wamid.C1', '966588888881', 'Ad Click', now(), 'from ad') \gset r4_
SELECT pg_temp.check(:'r4_lead_created'::boolean AND :'r4_lead_id' <> '', 'auto on: new lead created and linked');
SELECT pg_temp.check((SELECT owner_id = '7f000000-0000-0000-0000-0000000000a1' AND lead_name = 'Ad Click' AND lead_source = 'WhatsApp'
                        AND lead_status = 'عميل جديد' AND unified_phone = '966588888881' AND tenant_id = :'t'
                      FROM leads WHERE id = :'r4_lead_id'), 'auto lead: default owner, contact name, source WhatsApp, initial status');
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000002', 'wamid.C2', '966588888881', 'Ad Click', now(), 'again') \gset r5_
SELECT pg_temp.check(NOT :'r5_lead_created'::boolean AND :'r5_lead_id' = :'r4_lead_id'
                 AND (SELECT count(*) FROM leads WHERE unified_phone = '966588888881') = 1, 'auto on: second message reuses the lead (no duplicate)');
UPDATE phone_accounts SET default_owner_id = NULL WHERE id = '7f0000aa-0000-0000-0000-000000000002';
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000002', 'wamid.C3', '966577777771', NULL, now(), 'no owner set') \gset r6_
SELECT pg_temp.check((SELECT owner_id = '7f000000-0000-0000-0000-000000000001' AND lead_name = '+966577777771' FROM leads WHERE id = :'r6_lead_id'),
                     'auto lead without default owner: workspace admin owns it, name = number');
SELECT * FROM pg_temp.ingest(:'t', '7f0000aa-0000-0000-0000-000000000002', 'wamid.C4', '201000000006', NULL, now(), 'deleted lead number') \gset r7_
SELECT pg_temp.check(NOT :'r7_lead_created'::boolean AND :'r7_lead_id' = '', 'number of a lead in the recycle bin: not recreated, chat unlinked');

-- ── Cross-tenant ───────────────────────────────────────────────────────────
SELECT pg_temp.refused(format($$SELECT * FROM pg_temp.ingest(%L, %L, 'wamid.X1', '966511111111', NULL, now(), 'x')$$,
                              :'t', '7f0000aa-0000-0000-0000-000000000003'), 'cannot ingest into another workspace''s number');
SELECT * FROM pg_temp.ingest(:'t2', '7f0000aa-0000-0000-0000-000000000003', 'wamid.X2', '963932745657', NULL, now(), 'other') \gset r8_
SELECT pg_temp.check(:'r8_lead_id' = '' AND (SELECT tenant_id FROM messages WHERE id = :'r8_message_id') = :'t2',
                     'same sender in another workspace: never linked to this workspace''s lead');
SELECT pg_temp.refused(format($$SELECT * FROM pg_temp.ingest(%L, %L, 'wamid.A1', '966599999991', NULL, now(), 'x')$$,
                              :'t2', '7f0000aa-0000-0000-0000-000000000003'), 'a wamid of another workspace is refused');

-- ── Unsupported types, replies, media placeholder ──────────────────────────
SELECT * FROM wa_ingest_inbound_message(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.R1', '966599999991', NULL, now(),
  'reaction', '👍', NULL, NULL, '{"emoji":"👍","reacted_to":"wamid.A2"}', 'تفاعل 👍', 'wamid.A2') \gset r9_
SELECT pg_temp.check((SELECT content_type = 'reaction' AND metadata->>'emoji' = '👍'
                        AND reply_to_message_id = (SELECT id FROM messages WHERE wa_message_id = 'wamid.A2')
                      FROM messages WHERE id = :'r9_message_id'), 'reaction stored with metadata and reply link');
SELECT * FROM wa_ingest_inbound_message(:'t', '7f0000aa-0000-0000-0000-000000000001', 'wamid.U1', '966599999991', NULL, now(),
  'unsupported', 'رسالة غير مدعومة (order)', NULL, NULL, '{"type":"order"}', 'رسالة غير مدعومة', NULL) \gset
SELECT pg_temp.check(EXISTS (SELECT 1 FROM messages WHERE wa_message_id = 'wamid.U1' AND content_type = 'unsupported'), 'unsupported type stored as a placeholder');

-- ── Delivery statuses ──────────────────────────────────────────────────────
INSERT INTO messages (tenant_id, chat_id, sender_type, content_type, text_body, wa_message_id, delivery_status)
VALUES (:'t', :'r1_chat_id', 'agent', 'text', 'reply', 'wamid.OUT1', 'pending'),
       (:'t', :'r1_chat_id', 'agent', 'text', 'reply2', 'wamid.OUT2', 'sent');
SELECT pg_temp.check(wa_apply_status(:'t', 'wamid.OUT1', 'sent', '2026-12-16 11:00+00'), 'pending -> sent');
SELECT pg_temp.check(wa_apply_status(:'t', 'wamid.OUT1', 'read', '2026-12-16 11:02+00'), 'sent -> read (delivered skipped)');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.OUT1', 'delivered', '2026-12-16 11:01+00'), 'late delivered does not overwrite read');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.OUT1', 'sent', now()), 'late sent does not overwrite read');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.OUT1', 'failed', now(), '{"code":131026}'), 'failed does not overwrite read');
SELECT pg_temp.check((SELECT delivery_status = 'read' AND delivery_status_at = '2026-12-16 11:02+00' FROM messages WHERE wa_message_id = 'wamid.OUT1'),
                     'final status read with its time');
SELECT pg_temp.check(wa_apply_status(:'t', 'wamid.OUT2', 'failed', now(), '{"code":131047,"title":"Re-engagement message"}'), 'sent -> failed');
SELECT pg_temp.check((SELECT delivery_status = 'failed' AND error_details->>'code' = '131047' FROM messages WHERE wa_message_id = 'wamid.OUT2'),
                     'failed keeps the Meta error code');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.OUT2', 'sent', now()), 'late sent does not hide a failure');
SELECT pg_temp.check(wa_apply_status(:'t', 'wamid.OUT2', 'delivered', now()), 'delivered after failed (proof of success) is applied');
SELECT pg_temp.check(NOT wa_apply_status(:'t2', 'wamid.OUT1', 'read', now()), 'status for another workspace''s message is ignored');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.A1', 'read', now()), 'customer messages have no delivery status');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.OUT1', 'deleted', now()), 'unknown status ignored');
SELECT pg_temp.check(NOT wa_apply_status(:'t', 'wamid.nope', 'read', now()), 'status for an unknown message ignored');

-- Re-run check inside a rolled-back transaction: later migrations replace
-- wa_apply_status, and the suite must keep the latest definition.
BEGIN;
\i migrations/20260112000001_whatsapp_inbound.sql
SELECT pg_temp.check(true, 'migration re-runs cleanly');
ROLLBACK;

\echo ALL WHATSAPP INBOUND TESTS PASSED
