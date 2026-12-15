-- =============================================================================
--  WhatsApp media bucket: private, one folder per workspace.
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

SELECT pg_temp.check((SELECT NOT public FROM storage.buckets WHERE id = 'whatsapp_media'), 'whatsapp_media bucket is private');

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('5a000000-0000-0000-0000-000000000001', 'a@media.test', '{"full_name":"Owner A","company_name":"Media A"}'),
  ('5b000000-0000-0000-0000-000000000001', 'b@media.test', '{"full_name":"Owner B","company_name":"Media B"}');
SELECT tenant_id AS ta FROM profiles WHERE id = '5a000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS tb FROM profiles WHERE id = '5b000000-0000-0000-0000-000000000001' \gset
SELECT set_config('t.ta', :'ta', false), set_config('t.tb', :'tb', false);

-- Files written by the service role (bypasses RLS)
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('whatsapp_media', :'ta' || '/outbound/2026-12/a.jpg'),
  ('whatsapp_media', :'tb' || '/outbound/2026-12/b.jpg'),
  ('whatsapp_media', 'outbound/2026-12/legacy.jpg');

SET ROLE authenticated;
SELECT pg_temp.login('5a000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) FROM storage.objects WHERE bucket_id = 'whatsapp_media') = 1,
  'user sees only their own workspace files (not other workspaces, not legacy unprefixed files)');
SELECT pg_temp.check((SELECT name FROM storage.objects WHERE bucket_id = 'whatsapp_media') = current_setting('t.ta') || '/outbound/2026-12/a.jpg',
  'the visible file is in the own workspace folder');
INSERT INTO storage.objects (bucket_id, name) VALUES ('whatsapp_media', current_setting('t.ta') || '/outbound/2026-12/new.jpg');
SELECT pg_temp.check(true, 'user can upload into own workspace folder');
SELECT pg_temp.refused(format($$INSERT INTO storage.objects (bucket_id, name) VALUES ('whatsapp_media', %L)$$, current_setting('t.tb') || '/outbound/x.jpg'),
  'user cannot upload into another workspace folder');
SELECT pg_temp.refused($$INSERT INTO storage.objects (bucket_id, name) VALUES ('whatsapp_media', 'outbound/x.jpg')$$,
  'user cannot upload outside a workspace folder');
UPDATE storage.objects SET name = name || '.x' WHERE bucket_id = 'whatsapp_media';
DELETE FROM storage.objects WHERE bucket_id = 'whatsapp_media';
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) FROM storage.objects WHERE bucket_id = 'whatsapp_media' AND name NOT LIKE '%.x') = 4,
  'users cannot rename or delete media (no update/delete policy)');

SET ROLE authenticated;
SELECT pg_temp.login('5b000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) FROM storage.objects WHERE bucket_id = 'whatsapp_media') = 1, 'workspace B sees only its own file');
SELECT pg_temp.login(NULL);
SELECT pg_temp.check((SELECT count(*) FROM storage.objects WHERE bucket_id = 'whatsapp_media') = 0, 'no session sees nothing');
RESET ROLE;

-- Locked workspace: no access to its own media either
UPDATE tenants SET status = 'suspended' WHERE id = :'ta';
SET ROLE authenticated;
SELECT pg_temp.login('5a000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) FROM storage.objects WHERE bucket_id = 'whatsapp_media') = 0, 'locked workspace cannot read its media');
RESET ROLE;
\echo ALL STORAGE TESTS PASSED
