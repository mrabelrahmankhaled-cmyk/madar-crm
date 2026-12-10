-- =============================================================================
--  Migration : 20260103000004_mrr_by_currency.sql
--  * Official prices can be in USD while customers pay in EGP (InstaPay):
--    admin_activate_plan() records the currency actually paid (p_currency).
--  * admin_platform_kpis() reports MRR per currency, from the money actually
--    received: each paying tenant's latest confirmed payment (yearly / 12).
--    If that payment has no amount, the plan price in the plan currency is used.
-- =============================================================================

DROP FUNCTION IF EXISTS public.admin_activate_plan(uuid, text, text, timestamptz, numeric, text, text, uuid);

CREATE FUNCTION public.admin_activate_plan(
    p_tenant_id     UUID,
    p_plan_id       TEXT,
    p_billing_cycle TEXT,
    p_period_end    TIMESTAMPTZ DEFAULT NULL,   -- default: +1 month / +1 year from now
    p_amount        NUMERIC DEFAULT NULL,
    p_method        TEXT DEFAULT 'bank_transfer',
    p_reference     TEXT DEFAULT NULL,
    p_payment_id    UUID DEFAULT NULL,          -- confirm an existing pending request instead
    p_currency      TEXT DEFAULT NULL           -- currency actually paid (e.g. EGP via InstaPay); default: request / plan currency
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_currency TEXT := upper(nullif(trim(p_currency), ''));
    v_end TIMESTAMPTZ := COALESCE(p_period_end,
        NOW() + CASE p_billing_cycle WHEN 'yearly' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END);
    v_before JSONB;
BEGIN
    PERFORM public._assert_platform_admin();
    IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active) THEN
        RAISE EXCEPTION 'unknown plan %', p_plan_id;
    END IF;
    IF v_currency IS NOT NULL AND v_currency !~ '^[A-Z]{3}$' THEN
        RAISE EXCEPTION 'invalid currency %', p_currency;
    END IF;

    SELECT to_jsonb(t) INTO v_before FROM public.tenants t WHERE id = p_tenant_id AND NOT is_template;
    IF v_before IS NULL THEN RAISE EXCEPTION 'unknown tenant'; END IF;

    IF p_payment_id IS NOT NULL THEN
        UPDATE public.payment_records
        SET status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = NOW(),
            plan_id = p_plan_id, billing_cycle = p_billing_cycle,
            amount = COALESCE(p_amount, amount), currency = COALESCE(v_currency, currency),
            period_start = NOW(), period_end = v_end
        WHERE id = p_payment_id AND tenant_id = p_tenant_id AND status = 'pending';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'payment % is not a pending request of this tenant', p_payment_id;
        END IF;
    ELSE
        INSERT INTO public.payment_records (tenant_id, plan_id, billing_cycle, amount, currency, method, reference,
                                            status, period_start, period_end, confirmed_by, confirmed_at)
        VALUES (p_tenant_id, p_plan_id, p_billing_cycle, p_amount,
                COALESCE(v_currency, (SELECT currency FROM public.plans WHERE id = p_plan_id)),
                p_method, p_reference, 'confirmed', NOW(), v_end, auth.uid(), NOW());
    END IF;

    UPDATE public.tenants
    SET status = 'active', plan = p_plan_id, billing_cycle = p_billing_cycle, current_period_end = v_end
    WHERE id = p_tenant_id;

    PERFORM public._platform_log(p_tenant_id, 'activate_plan', jsonb_build_object(
        'plan', p_plan_id, 'cycle', p_billing_cycle, 'period_end', v_end, 'amount', p_amount,
        'currency', COALESCE(v_currency, (SELECT currency FROM public.payment_records WHERE id = p_payment_id),
                             (SELECT currency FROM public.plans WHERE id = p_plan_id)),
        'method', p_method, 'payment_id', p_payment_id,
        'before', jsonb_build_object('status', v_before->>'status', 'plan', v_before->>'plan')));
END $$;

DROP FUNCTION IF EXISTS public.admin_platform_kpis();
CREATE FUNCTION public.admin_platform_kpis()
RETURNS TABLE (
    tenants_total INTEGER, tenants_paying INTEGER, trials_active INTEGER,
    trials_ending_3d INTEGER, past_due INTEGER, suspended INTEGER,
    pending_payments INTEGER,
    mrr JSONB,                    -- {"USD": 158.0, "EGP": 1500.0}
    paying_without_price INTEGER  -- paying tenants with no amount and no plan price
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    WITH paying AS (
        SELECT t.id, t.plan, t.billing_cycle
        FROM public.tenants t
        WHERE NOT t.is_template AND t.status IN ('active', 'past_due')
    ),
    last_payment AS (
        SELECT DISTINCT ON (r.tenant_id) r.tenant_id, r.amount, r.currency, r.billing_cycle
        FROM public.payment_records r
        JOIN paying p ON p.id = r.tenant_id
        WHERE r.status = 'confirmed'
        ORDER BY r.tenant_id, r.confirmed_at DESC NULLS LAST, r.created_at DESC
    ),
    monthly AS (
        SELECT
            CASE WHEN lp.amount IS NOT NULL THEN lp.currency ELSE pl.currency END AS currency,
            CASE
                WHEN lp.amount IS NOT NULL THEN
                    CASE coalesce(lp.billing_cycle, p.billing_cycle) WHEN 'yearly' THEN lp.amount / 12 ELSE lp.amount END
                WHEN coalesce(p.billing_cycle, 'monthly') = 'yearly' THEN pl.price_yearly / 12
                ELSE pl.price_monthly
            END AS amount
        FROM paying p
        LEFT JOIN last_payment lp ON lp.tenant_id = p.id
        LEFT JOIN public.plans pl ON pl.id = p.plan
    )
    SELECT
        (SELECT count(*)::int FROM public.tenants t WHERE NOT t.is_template),
        (SELECT count(*)::int FROM paying),
        (SELECT count(*)::int FROM public.tenants t WHERE NOT t.is_template AND t.status = 'trial' AND t.trial_ends_at > NOW()),
        (SELECT count(*)::int FROM public.tenants t WHERE NOT t.is_template AND t.status = 'trial'
                AND t.trial_ends_at BETWEEN NOW() AND NOW() + INTERVAL '3 days'),
        (SELECT count(*)::int FROM public.tenants t WHERE NOT t.is_template AND t.status = 'past_due'),
        (SELECT count(*)::int FROM public.tenants t WHERE NOT t.is_template AND t.status = 'suspended'),
        (SELECT count(*)::int FROM public.payment_records WHERE status = 'pending'),
        COALESCE((SELECT jsonb_object_agg(m.currency, round(m.total, 2))
                  FROM (SELECT currency, sum(amount) AS total FROM monthly
                        WHERE amount IS NOT NULL AND currency IS NOT NULL GROUP BY currency) m), '{}'::jsonb),
        (SELECT count(*)::int FROM monthly WHERE amount IS NULL);
END $$;

DO $$
DECLARE f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'public.admin_activate_plan(uuid, text, text, timestamptz, numeric, text, text, uuid, text)',
        'public.admin_platform_kpis()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END LOOP;
END $$;
