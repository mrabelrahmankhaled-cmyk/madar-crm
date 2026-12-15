-- =============================================================================
--  Base lead fields exist for the template and for new workspaces.
-- =============================================================================
\set ON_ERROR_STOP on
\set QUIET on
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF;
    RAISE NOTICE 'pass: %', msg;
END $$;

SELECT pg_temp.check(
  (SELECT count(*) FROM system_fields WHERE tenant_id = '00000000-0000-0000-0000-000000000000' AND module = 'LEADS'
     AND field_name IN ('lead_name','unified_phone','lead_status','lead_source','owner_id','last_contact_date')) = 6,
  'template has the 6 base lead fields');

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('b5000000-0000-0000-0000-000000000001', 'owner@base.test', '{"full_name":"Owner B","company_name":"Base Co"}');
SELECT tenant_id AS tb FROM profiles WHERE id = 'b5000000-0000-0000-0000-000000000001' \gset

SELECT pg_temp.check(
  (SELECT string_agg(field_name, ',' ORDER BY display_order) FROM system_fields
    WHERE tenant_id = :'tb' AND module = 'LEADS' AND section_name = 'معلومات العميل (أساسي)')
  = 'lead_name,unified_phone,lead_status,lead_source,owner_id,last_contact_date',
  'new workspace gets base fields in order (name, phone, status, source, owner, last contact)');
SELECT pg_temp.check(
  (SELECT bool_and(is_required) FROM system_fields WHERE tenant_id = :'tb' AND field_name IN ('lead_name','unified_phone')),
  'name and phone are required');
SELECT pg_temp.check(
  (SELECT field_type::text FROM system_fields WHERE tenant_id = :'tb' AND field_name = 'owner_id') = 'LOOKUP',
  'owner field is an employee lookup');
\echo ALL BASE FIELD TESTS PASSED
