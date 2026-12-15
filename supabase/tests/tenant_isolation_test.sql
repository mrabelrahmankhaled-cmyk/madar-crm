-- =============================================================================
--  Tenant isolation test. Run with:  ./supabase/tests/run_tests.sh
--  Every check raises an exception on failure, so the script stops at the first
--  leak. Runs against a throwaway database built by reset_db.sh.
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on

-- Helper: act as a signed-in user (what Supabase does with the user's JWT).
CREATE OR REPLACE FUNCTION pg_temp.login(p_uid uuid) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', p_uid::text, false);
$$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF;
    RAISE NOTICE 'pass: %', msg;
END $$;

-- ---------------------------------------------------------------------------
-- Setup (as superuser = the Supabase auth service)
-- ---------------------------------------------------------------------------
-- Two self-serve signups => two tenants
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'owner@a.test', '{"full_name":"Owner A","company_name":"Alpha Realty"}'),
  ('b0000000-0000-0000-0000-000000000001', 'owner@b.test', '{"full_name":"Owner B","company_name":"Beta Clinics"}');

SELECT tenant_id AS tenant_a FROM profiles WHERE id = 'a0000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS tenant_b FROM profiles WHERE id = 'b0000000-0000-0000-0000-000000000001' \gset

SELECT pg_temp.check(:'tenant_a' <> :'tenant_b', 'each signup gets its own tenant');
SELECT pg_temp.check((SELECT role = 'ADMIN' FROM profiles WHERE id = 'a0000000-0000-0000-0000-000000000001'),
                     'tenant owner becomes ADMIN');
SELECT pg_temp.check((SELECT count(*) = 7 FROM roles WHERE tenant_id = :'tenant_a'), 'template roles cloned into tenant');
SELECT pg_temp.check((SELECT count(*) = 6 FROM system_fields WHERE tenant_id = :'tenant_a'), 'base fields (6) cloned into tenant');

-- An employee invited into A (server sets app_metadata with the service key)
SELECT id AS rep_role_a FROM roles WHERE tenant_id = :'tenant_a' AND name = 'موظفة مبيعات' \gset
INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('a0000000-0000-0000-0000-000000000002', 'rep@a.test',
   json_build_object('tenant_id', :'tenant_a', 'role', 'SALES_REP', 'dynamic_role_id', :'rep_role_a')::jsonb,
   '{"full_name":"Rep A"}');

-- ---------------------------------------------------------------------------
-- Signup abuse
-- ---------------------------------------------------------------------------
DO $$ BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data)
    VALUES (gen_random_uuid(), 'x@x.test', '{"full_name":"x"}');
    RAISE EXCEPTION 'FAIL: signup without invite/company was accepted';
EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: signup without invitation or company name is rejected';
END $$;

-- A user trying to self-assign ADMIN or join A via *user* metadata
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'evil@c.test',
   json_build_object('full_name','Evil','company_name','Evil Co','role','ADMIN','tenant_id', :'tenant_a')::jsonb);
SELECT pg_temp.check(
    (SELECT tenant_id <> :'tenant_a' FROM profiles WHERE id = 'c0000000-0000-0000-0000-000000000001'),
    'user_metadata.tenant_id is ignored (cannot join another tenant)');

-- Seat limit
UPDATE tenants SET seat_limit_override = 2 WHERE id = :'tenant_a';  -- seat_limit is derived from plan / override
DO $$ BEGIN
    INSERT INTO auth.users (id, email, raw_app_meta_data)
    VALUES (gen_random_uuid(), 'extra@a.test',
            json_build_object('tenant_id', (SELECT tenant_id FROM profiles WHERE id='a0000000-0000-0000-0000-000000000001'))::jsonb);
    RAISE EXCEPTION 'FAIL: seat limit not enforced';
EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: seat limit enforced on invite';
END $$;

-- ---------------------------------------------------------------------------
-- Data as tenant users (RLS active)
-- ---------------------------------------------------------------------------
SET ROLE authenticated;

SELECT pg_temp.login('a0000000-0000-0000-0000-000000000001');
INSERT INTO leads (owner_id, lead_name, unified_phone)
VALUES ('a0000000-0000-0000-0000-000000000001', 'Lead A1', '+201000000001'),
       ('a0000000-0000-0000-0000-000000000002', 'Lead A2 (rep)', '+201000000002');
SELECT id AS lead_a1 FROM leads WHERE lead_name = 'Lead A1' \gset
INSERT INTO lead_notes (lead_id, created_by, note_text) VALUES (:'lead_a1', 'a0000000-0000-0000-0000-000000000001', 'secret note A');
SELECT pg_temp.check((SELECT count(*) = 2 FROM leads), 'owner A sees both A leads');

SELECT pg_temp.login('b0000000-0000-0000-0000-000000000001');
-- Same phone number in another tenant must be allowed (per-tenant uniqueness)
INSERT INTO leads (owner_id, lead_name, unified_phone)
VALUES ('b0000000-0000-0000-0000-000000000001', 'Lead B1', '+201000000001');

SELECT pg_temp.check((SELECT count(*) = 1 FROM leads), 'owner B sees only B leads');
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads WHERE id = :'lead_a1'), 'B cannot read A lead by id');
SELECT pg_temp.check((SELECT count(*) = 0 FROM lead_notes), 'B cannot read A notes');
SELECT pg_temp.check((SELECT count(*) = 1 FROM profiles), 'B sees only own profiles');
SELECT pg_temp.check((SELECT count(*) = 7 FROM roles), 'B sees only own roles');
SELECT pg_temp.check((SELECT count(*) = 1 FROM tenants), 'B sees only own tenant row');
SELECT pg_temp.check((SELECT count(*) = 1 FROM public.get_users_in_my_scope(auth.uid())),
                     'scope=ALL returns only users of my tenant');
SELECT pg_temp.check((SELECT count(*) = 0 FROM public.get_users_in_my_scope('a0000000-0000-0000-0000-000000000001')),
                     'cannot query scope of a user in another tenant');
SELECT pg_temp.check((SELECT count(*) = 1 FROM public.get_transfer_users_in_my_scope(auth.uid())),
                     'transfer scope limited to my tenant');

UPDATE leads SET lead_name = 'hacked' WHERE id = :'lead_a1';
DELETE FROM leads WHERE id = :'lead_a1';

SELECT set_config('test.tenant_a', :'tenant_a', false);
DO $$ BEGIN
    INSERT INTO leads (owner_id, lead_name, unified_phone, tenant_id)
    VALUES ('b0000000-0000-0000-0000-000000000001', 'planted', '+209', current_setting('test.tenant_a')::uuid);
    RAISE EXCEPTION 'FAIL: B inserted a lead into tenant A';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: B cannot insert rows into tenant A';
END $$;


DO $$ BEGIN
    -- Assign a lead to a user of another tenant
    INSERT INTO leads (owner_id, lead_name, unified_phone)
    VALUES ('a0000000-0000-0000-0000-000000000001', 'gift', '+208');
    RAISE EXCEPTION 'FAIL: lead assigned to a user of another tenant';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: cannot assign leads to users of another tenant';
END $$;

SELECT set_config('test.lead_a1', :'lead_a1', false);
DO $$ BEGIN
    INSERT INTO lead_notes (lead_id, created_by, note_text)
    VALUES (current_setting('test.lead_a1')::uuid, 'b0000000-0000-0000-0000-000000000001', 'planted note');
    RAISE EXCEPTION 'FAIL: B attached a note to an A lead';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: cannot attach notes to another tenant''s lead';
END $$;

SELECT set_config('test.role_a', :'rep_role_a', false);
DO $$ BEGIN
    UPDATE profiles SET dynamic_role_id = current_setting('test.role_a')::uuid
    WHERE id = 'b0000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'FAIL: B took a role from tenant A';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: cannot assign a role that belongs to another tenant';
END $$;

DO $$ BEGIN
    INSERT INTO permissions (name, description) VALUES ('god_mode', 'x');
    RAISE EXCEPTION 'FAIL: tenant admin changed the global permission catalogue';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: global permissions are read-only for tenants';
END $$;

DO $$ BEGIN
    PERFORM public.provision_tenant('sneaky', NULL, '');
    RAISE EXCEPTION 'FAIL: authenticated user could call provision_tenant';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: provision_tenant is service-role only';
END $$;

-- A's data is untouched by B's attempts
SELECT pg_temp.login('a0000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT lead_name = 'Lead A1' FROM leads WHERE id = :'lead_a1'), 'A lead not modified/deleted by B');
SELECT pg_temp.check((SELECT count(*) = 1 FROM lead_notes), 'A notes intact and only A notes visible');

-- Existing RBAC still works inside a tenant: rep (OWN scope) sees only own leads
SELECT pg_temp.login('a0000000-0000-0000-0000-000000000002');
SELECT pg_temp.check((SELECT count(*) = 1 AND min(lead_name) = 'Lead A2 (rep)' FROM leads),
                     'rep with OWN scope still sees only own leads');

-- Audit rows land in the right tenant
SELECT pg_temp.login('a0000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) > 0 FROM sys_audit_logs WHERE table_name = 'leads'),
                     'A can see its own audit log');
SELECT pg_temp.login('b0000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT bool_and(new_data->>'tenant_id' = tenant_id::text) FROM sys_audit_logs WHERE new_data IS NOT NULL),
                     'B audit log contains only B rows');

-- ---------------------------------------------------------------------------
-- Service role (webhooks / server actions) - RLS bypassed, trigger still guards
-- ---------------------------------------------------------------------------
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SET ROLE service_role;
SELECT set_config('test.tenant_b', :'tenant_b', false);

INSERT INTO leads (owner_id, lead_name, unified_phone)
VALUES ('a0000000-0000-0000-0000-000000000002', 'from webhook', '+201000000099');
SELECT pg_temp.check(
    (SELECT tenant_id = :'tenant_a' FROM leads WHERE lead_name = 'from webhook'),
    'service-role insert gets tenant from the owner');

DO $$ BEGIN
    INSERT INTO system_settings (key, value) VALUES ('orphan', 'true');
    RAISE EXCEPTION 'FAIL: service role inserted a row with no tenant';
EXCEPTION WHEN not_null_violation OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: rows without a resolvable tenant are rejected';
END $$;

DO $$ BEGIN
    UPDATE leads SET tenant_id = current_setting('test.tenant_b')::uuid
    WHERE lead_name = 'from webhook';
    RAISE EXCEPTION 'FAIL: tenant_id was moved';
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'pass: tenant_id cannot be changed, even by the service role';
END $$;

-- Import path: upsert on (tenant_id, unified_phone) with tenant filled by trigger
INSERT INTO leads (owner_id, lead_name, unified_phone, tenant_id)
VALUES ('b0000000-0000-0000-0000-000000000001', 'dup', '+201000000001', :'tenant_b')
ON CONFLICT (tenant_id, unified_phone) DO NOTHING;
SELECT pg_temp.check(
    (SELECT count(*) = 1 FROM leads WHERE tenant_id = :'tenant_b' AND unified_phone = '+201000000001'),
    'import upsert de-duplicates within the tenant only');

-- ---------------------------------------------------------------------------
-- Suspended tenant loses access
-- ---------------------------------------------------------------------------
RESET ROLE;
UPDATE tenants SET status = 'suspended' WHERE id = :'tenant_a';
SET ROLE authenticated;
SELECT pg_temp.login('a0000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads), 'suspended tenant sees no data');
RESET ROLE;
UPDATE tenants SET status = 'trial', trial_ends_at = now() - interval '1 day' WHERE id = :'tenant_a';
SET ROLE authenticated;
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads), 'expired trial sees no data');
RESET ROLE;

\echo 'ALL TENANT ISOLATION TESTS PASSED'
