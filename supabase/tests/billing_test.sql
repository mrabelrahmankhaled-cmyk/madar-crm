-- =============================================================================
--  Phase 2.1 billing & platform-admin tests. Run with ./supabase/tests/run_tests.sh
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
-- Expect a statement to be refused (any error). Fails the suite if it succeeds.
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

-- ---------------------------------------------------------------------------
-- Setup (auth service / superuser)
-- ---------------------------------------------------------------------------
TRUNCATE public.platform_admins;
\ir ../sql/set_plan_prices_usd.sql
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'owner@alpha.test', '{"full_name":"Owner A","company_name":"Alpha Billing","phone":"+201000000000"}'),
  ('b1000000-0000-0000-0000-000000000001', 'owner@beta.test',  '{"full_name":"Owner B","company_name":"Beta Billing"}'),
  ('f1000000-0000-0000-0000-000000000001', 'me@platform.test', '{"full_name":"Platform Owner","company_name":"Platform HQ"}');
INSERT INTO public.platform_admins (user_id, note) VALUES ('f1000000-0000-0000-0000-000000000001', 'owner');

SELECT tenant_id AS ta FROM profiles WHERE id = 'a1000000-0000-0000-0000-000000000001' \gset
SELECT tenant_id AS tb FROM profiles WHERE id = 'b1000000-0000-0000-0000-000000000001' \gset
SELECT set_config('t.ta', :'ta', false), set_config('t.tb', :'tb', false);

INSERT INTO auth.users (id, email, raw_app_meta_data, raw_user_meta_data) VALUES
  ('a1000000-0000-0000-0000-000000000002', 'rep@alpha.test',
   json_build_object('tenant_id', :'ta', 'role', 'SALES_REP')::jsonb, '{"full_name":"Rep A"}');

SELECT pg_temp.check(
  (SELECT plan = 'trial' AND seat_limit = 5 AND contact_email = 'owner@alpha.test'
          AND contact_phone = '+201000000000' AND contact_name = 'Owner A'
   FROM tenants WHERE id = :'ta'),
  'signup creates a trial tenant (5 seats) with contact details');

-- Some data in A to check access later
SET ROLE authenticated;
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
INSERT INTO leads (owner_id, lead_name, unified_phone) VALUES ('a1000000-0000-0000-0000-000000000001', 'Alpha lead', '+2011');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Plans are public, read-only
-- ---------------------------------------------------------------------------
SET ROLE anon;
SELECT pg_temp.login(NULL);
SELECT pg_temp.check((SELECT array_agg(id ORDER BY sort_order) = ARRAY['starter','growth','business'] FROM plans),
                     'visitors see only the 3 public plans (pricing page)');
SELECT pg_temp.refused($$UPDATE plans SET price_monthly = 1 WHERE id = 'growth'$$, 'visitors cannot change plans');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- A tenant admin cannot touch platform data or their own subscription
-- ---------------------------------------------------------------------------
SET ROLE authenticated;
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT array_agg(id ORDER BY sort_order) = ARRAY['trial','starter','growth','business'] FROM plans),
                     'tenant sees public plans + its own (hidden) trial plan');
SELECT pg_temp.refused($$SELECT * FROM platform_admins$$, 'tenant admin cannot read platform_admins');
SELECT pg_temp.refused($$INSERT INTO platform_admins (user_id) VALUES ('a1000000-0000-0000-0000-000000000001')$$,
                       'tenant admin cannot make itself a platform admin');
SELECT pg_temp.refused($$SELECT * FROM platform_audit_log$$, 'tenant admin cannot read the platform audit log');
SELECT pg_temp.refused($$UPDATE tenants SET status = 'active', plan = 'business' WHERE id = current_setting('t.ta')::uuid$$,
                       'tenant admin cannot activate its own subscription');
SELECT pg_temp.refused($$UPDATE tenants SET seat_limit_override = 999 WHERE id = current_setting('t.ta')::uuid$$,
                       'tenant admin cannot raise its own seat limit');
SELECT pg_temp.refused($$INSERT INTO payment_records (tenant_id, plan_id, billing_cycle, method, status)
                         VALUES (current_setting('t.ta')::uuid, 'business', 'yearly', 'cash', 'confirmed')$$,
                       'tenant admin cannot insert a confirmed payment');
SELECT pg_temp.refused($$SELECT public.admin_activate_plan(current_setting('t.ta')::uuid, 'business', 'yearly')$$,
                       'tenant admin cannot call admin_activate_plan');
SELECT pg_temp.refused($$SELECT public.admin_extend_trial(current_setting('t.ta')::uuid, 30)$$,
                       'tenant admin cannot extend its own trial');
SELECT pg_temp.refused($$SELECT * FROM public.admin_list_tenants()$$, 'tenant admin cannot list all tenants');
SELECT pg_temp.refused($$SELECT * FROM public.admin_platform_kpis()$$, 'tenant admin cannot read platform KPIs');
SELECT pg_temp.refused($$SELECT * FROM public.admin_list_payments()$$, 'tenant admin cannot list all payments');
SELECT pg_temp.check((SELECT tenant_name = 'Alpha Billing' AND status = 'trial' AND has_access AND seats_used = 2
                             AND seat_limit = 5 AND is_tenant_admin AND days_left BETWEEN 13 AND 14
                      FROM get_my_subscription()),
                     'get_my_subscription shows trial, 2/5 seats, ~14 days left');

-- Upgrade request (manual payment)
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000002');
SELECT pg_temp.refused($$SELECT public.request_plan_change('growth', 'monthly', 'instapay', 'X')$$,
                       'a sales rep cannot file a plan change');
SELECT pg_temp.check((SELECT count(*) = 0 FROM payment_records), 'a sales rep cannot see billing history');

SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused($$SELECT public.request_plan_change('growth', 'monthly', 'online', 'X')$$,
                       'tenants cannot fake an online (gateway) payment');
SELECT public.request_plan_change('growth', 'monthly', 'instapay', 'IPN-778812', 'paid from company account') AS req_a \gset
SELECT set_config('t.req_a', :'req_a', false);
SELECT pg_temp.check((SELECT status = 'pending' AND method = 'instapay' AND reference = 'IPN-778812' FROM payment_records WHERE id = :'req_a'),
                     'tenant admin files a pending upgrade request');
SELECT pg_temp.check((SELECT pending_request FROM get_my_subscription()), 'subscription shows a pending request');

SELECT pg_temp.login('b1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM payment_records), 'tenant B cannot see tenant A payments');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Trial expires: locked out, but can still see status and pay
-- ---------------------------------------------------------------------------
UPDATE tenants SET trial_ends_at = now() - interval '1 hour' WHERE id = :'ta';
SET ROLE authenticated;
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads), 'expired trial: CRM data is locked');
SELECT pg_temp.check((SELECT NOT has_access AND status = 'trial' AND days_left = 0 FROM get_my_subscription()),
                     'expired trial: paywall can still read its status');
SELECT public.request_plan_change('starter', 'yearly', 'bank_transfer', 'TRX-1') IS NOT NULL AS ok \gset
SELECT pg_temp.check(:'ok'::boolean, 'expired trial: admin can still file a payment to unlock');
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) = 1 FROM payment_records WHERE status = 'pending'),
                     'a new request supersedes the previous pending one (max 1 pending)');
SELECT pg_temp.check((SELECT status = 'rejected' AND notes LIKE '%superseded%' FROM payment_records WHERE id = :'req_a'),
                     'the superseded request is kept as history');
SELECT id AS req_b FROM payment_records WHERE status = 'pending' \gset
SET ROLE authenticated;

-- ---------------------------------------------------------------------------
-- Platform admin
-- ---------------------------------------------------------------------------
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads WHERE lead_name = 'Alpha lead'),
                     'platform admin does NOT get access to tenant CRM data');
SELECT pg_temp.check((SELECT count(*) >= 2 FROM admin_list_tenants() WHERE name IN ('Alpha Billing', 'Beta Billing')),
                     'platform admin lists all tenants');
SELECT pg_temp.check((SELECT leads_count = 1 AND pending_payments = 1 AND contact_phone = '+201000000000'
                      FROM admin_list_tenants() WHERE name = 'Alpha Billing'),
                     'directory shows leads count, pending payments, contact');
SELECT pg_temp.check((SELECT trials_active >= 2 AND pending_payments = 1 FROM admin_platform_kpis()), 'KPIs work');
SELECT pg_temp.check((SELECT count(*) = 1 AND min(reference) = 'TRX-1' FROM admin_list_payments('pending') WHERE tenant_id = :'ta'),
                     'platform admin sees the pending payment queue across tenants');
SELECT set_config('t.req_a', :'req_a', false);
SELECT pg_temp.refused($$SELECT public.admin_activate_plan(current_setting('t.ta')::uuid, 'growth', 'monthly', NULL, 1, 'instapay', NULL, current_setting('t.req_a')::uuid)$$,
                       'a superseded request cannot be confirmed');
SELECT pg_temp.check((SELECT status = 'trial' FROM admin_list_tenants() WHERE name = 'Alpha Billing'),
                     '...and the failed confirmation did not activate the tenant');

SELECT pg_temp.check((SELECT amount = 390 AND currency = 'USD' FROM admin_list_payments('pending') WHERE id = :'req_b'),
                     'request stores the USD list price (starter yearly = $390)');
-- Customer paid 1500 EGP by InstaPay for Growth monthly
SELECT public.admin_activate_plan(:'ta', 'growth', 'monthly', NULL, 1500, 'instapay', NULL, :'req_b', 'EGP');
RESET ROLE;
SELECT pg_temp.check((SELECT status = 'active' AND plan = 'growth' AND seat_limit = 15
                             AND current_period_end BETWEEN now() + interval '27 days' AND now() + interval '32 days'
                      FROM tenants WHERE id = :'ta'),
                     'activation: active, Growth, 15 seats, period ends in ~1 month');
SELECT pg_temp.check((SELECT status = 'confirmed' AND amount = 1500 AND confirmed_by = 'f1000000-0000-0000-0000-000000000001'
                      FROM payment_records WHERE id = :'req_b'),
                     'activation confirms the pending request (plan/cycle set by the platform admin)');
SELECT pg_temp.check((SELECT currency = 'EGP' FROM payment_records WHERE id = :'req_b'),
                     'confirmed payment keeps the currency actually paid (EGP)');

SET ROLE authenticated;
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 1 FROM leads), 'unlock is immediate: tenant sees its data again');

SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT pg_temp.login('b1000000-0000-0000-0000-000000000001');
SELECT public.request_plan_change('starter', 'monthly', 'bank_transfer', 'WRONG-REF') AS req_c \gset
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT set_config('t.req_c', :'req_c', false);
SELECT pg_temp.refused($$SELECT public.admin_reject_payment(current_setting('t.req_c')::uuid, '  ')$$,
                       'rejecting requires a reason');
SELECT pg_temp.check((SELECT contact_email = 'owner@beta.test' AND tenant_name = 'Beta Billing' AND tenant_status = 'trial'
                      FROM admin_list_payments('pending') WHERE id = :'req_c'),
                     'payment queue includes tenant name, status and contact details');
SELECT public.admin_reject_payment(:'req_c', 'transfer not found');
SELECT pg_temp.login('b1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT status = 'rejected' AND rejection_reason = 'transfer not found' FROM payment_records WHERE id = :'req_c'),
                     'tenant admin sees the rejection reason on its own request');
SELECT pg_temp.refused($$SELECT * FROM public.admin_list_audit_log()$$, 'tenant admin cannot read the platform audit log via RPC');
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_set_seat_override(:'ta', 20);
RESET ROLE;
SELECT pg_temp.check((SELECT seat_limit = 20 FROM tenants WHERE id = :'ta'), 'custom seat override applies');
SET ROLE authenticated;
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_set_seat_override(:'ta', NULL);
RESET ROLE;
SELECT pg_temp.check((SELECT seat_limit = 15 FROM tenants WHERE id = :'ta'), 'clearing the override returns to the plan limit');

SET ROLE authenticated;
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_set_tenant_status(:'ta', 'suspended', 'test');
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 0 FROM leads), 'suspended: locked');
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_set_tenant_status(:'ta', 'past_due', 'grace');
SELECT pg_temp.login('a1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) = 1 FROM leads), 'past_due: still has access (grace period)');
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused($$SELECT public.admin_set_tenant_status(current_setting('t.ta')::uuid, 'trial')$$,
                       'status cannot be set to trial directly (use extend_trial)');

-- Extend an already-expired trial: counts from today
RESET ROLE;
UPDATE tenants SET trial_ends_at = now() - interval '10 days' WHERE id = :'tb';
SET ROLE authenticated;
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_extend_trial(:'tb', 7);
RESET ROLE;
SELECT pg_temp.check((SELECT trial_ends_at BETWEEN now() + interval '6 days 23 hours' AND now() + interval '7 days 1 hour'
                      FROM tenants WHERE id = :'tb'),
                     'extending an expired trial counts 7 days from today');
SELECT pg_temp.check((SELECT status = 'rejected' AND rejection_reason = 'transfer not found' FROM payment_records WHERE id = :'req_c'),
                     'rejected request recorded with the reason');
SELECT pg_temp.check((SELECT rejection_reason = 'تم استبداله بطلب أحدث' FROM payment_records WHERE id = :'req_a'),
                     'superseded request shows a readable reason');
SET ROLE authenticated;
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT pg_temp.check((SELECT count(*) >= 7 AND bool_and(actor_email = 'me@platform.test')
                             AND bool_or(action = 'reject_payment' AND tenant_name = 'Beta Billing')
                      FROM admin_list_audit_log(50)),
                     'audit RPC returns actions with actor email and tenant name');
RESET ROLE;
SELECT pg_temp.check(
  (SELECT array_agg(action ORDER BY created_at) = ARRAY['activate_plan','reject_payment','set_seat_override','set_seat_override','set_status','set_status','extend_trial']
          AND bool_and(actor_id = 'f1000000-0000-0000-0000-000000000001')
   FROM platform_audit_log),
  'every platform action is in the audit log with the actor');

-- Re-activating a deactivated user cannot bypass the seat limit
UPDATE tenants SET seat_limit_override = 2 WHERE id = :'ta';                -- A has 2 active users
UPDATE profiles SET is_active = false WHERE id = 'a1000000-0000-0000-0000-000000000002';
INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
  ('a1000000-0000-0000-0000-000000000003', 'rep2@alpha.test', json_build_object('tenant_id', :'ta')::jsonb);
SELECT pg_temp.refused($$UPDATE profiles SET is_active = true WHERE id = 'a1000000-0000-0000-0000-000000000002'$$,
                       'reactivating a user at the seat limit is refused');
UPDATE profiles SET is_active = false WHERE id = 'a1000000-0000-0000-0000-000000000003';
UPDATE profiles SET is_active = true  WHERE id = 'a1000000-0000-0000-0000-000000000002';
SELECT pg_temp.check(true, 'reactivating works once a seat is free');

-- MRR per currency: A pays 1500 EGP / month (past_due still counts);
-- B activated on Business yearly with no amount -> plan price 1490 USD / 12.
SET ROLE authenticated;
SELECT pg_temp.login('f1000000-0000-0000-0000-000000000001');
SELECT public.admin_activate_plan(:'tb', 'business', 'yearly', NULL, NULL, 'bank_transfer', 'WIRE-9');
SELECT pg_temp.refused($$SELECT public.admin_activate_plan(current_setting('t.tb')::uuid, 'business', 'yearly', NULL, NULL, 'cash', NULL, NULL, 'dollars')$$,
                       'invalid currency code is refused');
SELECT pg_temp.check((SELECT mrr = '{"EGP": 1500.00, "USD": 124.17}'::jsonb AND tenants_paying = 2 AND paying_without_price = 0
                      FROM admin_platform_kpis()),
                     'MRR is reported per currency: 1500 EGP + 124.17 USD');
RESET ROLE;
SELECT pg_temp.check((SELECT currency = 'USD' AND amount IS NULL FROM payment_records WHERE tenant_id = :'tb' AND status = 'confirmed'),
                     'manual activation without currency uses the plan currency (USD)');

\echo 'ALL BILLING TESTS PASSED'
