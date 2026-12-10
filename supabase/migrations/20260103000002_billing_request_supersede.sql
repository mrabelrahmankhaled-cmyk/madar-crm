-- =============================================================================
--  Migration : 20260103000002_billing_request_supersede.sql
--  A tenant keeps at most ONE pending plan-change request.
--  Filing a new one supersedes (rejects) the previous pending one, so an admin
--  who typed a wrong transfer reference can simply submit again, and the
--  platform admin's queue never fills with duplicates.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.request_plan_change(
    p_plan_id       TEXT,
    p_billing_cycle TEXT,
    p_method        TEXT,
    p_reference     TEXT DEFAULT NULL,
    p_notes         TEXT DEFAULT NULL
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_tenant UUID;
    v_role   public.app_role;
    v_plan   public.plans%ROWTYPE;
    v_id     UUID;
BEGIN
    -- Resolve tenant WITHOUT the access check: locked-out tenants must be able to pay.
    SELECT p.tenant_id, p.role INTO v_tenant, v_role
    FROM public.profiles p JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.id = auth.uid() AND NOT t.is_template;
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'not a member of any workspace' USING ERRCODE = '42501';
    END IF;
    IF v_role IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'only the workspace admin can request a plan change' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_plan FROM public.plans WHERE id = p_plan_id AND is_public AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'unknown plan %', p_plan_id;
    END IF;
    IF p_billing_cycle NOT IN ('monthly', 'yearly') THEN
        RAISE EXCEPTION 'invalid billing cycle';
    END IF;
    IF p_method NOT IN ('bank_transfer', 'instapay', 'cash', 'other') THEN
        RAISE EXCEPTION 'invalid payment method';  -- 'online' is reserved for the gateway webhook
    END IF;

    -- Supersede any earlier pending request of this tenant.
    UPDATE public.payment_records
    SET status = 'rejected',
        notes  = trim(both ' ' from coalesce(notes, '') || ' | superseded by a newer request'),
        confirmed_at = NOW()
    WHERE tenant_id = v_tenant AND status = 'pending';

    INSERT INTO public.payment_records (tenant_id, plan_id, billing_cycle, amount, currency,
                                        method, reference, notes, status, requested_by)
    VALUES (v_tenant, v_plan.id, p_billing_cycle,
            CASE p_billing_cycle WHEN 'yearly' THEN v_plan.price_yearly ELSE v_plan.price_monthly END,
            v_plan.currency, p_method, left(p_reference, 200), left(p_notes, 1000), 'pending', auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.request_plan_change(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Confirming a payment id must refer to a PENDING request of that tenant
-- (never re-confirm a superseded / rejected one). Same function otherwise.
CREATE OR REPLACE FUNCTION public.admin_activate_plan(
    p_tenant_id     UUID,
    p_plan_id       TEXT,
    p_billing_cycle TEXT,
    p_period_end    TIMESTAMPTZ DEFAULT NULL,   -- default: +1 month / +1 year from now
    p_amount        NUMERIC DEFAULT NULL,
    p_method        TEXT DEFAULT 'bank_transfer',
    p_reference     TEXT DEFAULT NULL,
    p_payment_id    UUID DEFAULT NULL           -- confirm an existing pending request instead
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_end TIMESTAMPTZ := COALESCE(p_period_end,
        NOW() + CASE p_billing_cycle WHEN 'yearly' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END);
    v_before JSONB;
BEGIN
    PERFORM public._assert_platform_admin();
    IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active) THEN
        RAISE EXCEPTION 'unknown plan %', p_plan_id;
    END IF;

    SELECT to_jsonb(t) INTO v_before FROM public.tenants t WHERE id = p_tenant_id AND NOT is_template;
    IF v_before IS NULL THEN RAISE EXCEPTION 'unknown tenant'; END IF;

    IF p_payment_id IS NOT NULL THEN
        UPDATE public.payment_records
        SET status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = NOW(),
            plan_id = p_plan_id, billing_cycle = p_billing_cycle,
            amount = COALESCE(p_amount, amount), period_start = NOW(), period_end = v_end
        WHERE id = p_payment_id AND tenant_id = p_tenant_id AND status = 'pending';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'payment % is not a pending request of this tenant', p_payment_id;
        END IF;
    ELSE
        INSERT INTO public.payment_records (tenant_id, plan_id, billing_cycle, amount, method, reference,
                                            status, period_start, period_end, confirmed_by, confirmed_at)
        VALUES (p_tenant_id, p_plan_id, p_billing_cycle, p_amount, p_method, p_reference,
                'confirmed', NOW(), v_end, auth.uid(), NOW());
    END IF;

    UPDATE public.tenants
    SET status = 'active', plan = p_plan_id, billing_cycle = p_billing_cycle, current_period_end = v_end
    WHERE id = p_tenant_id;

    PERFORM public._platform_log(p_tenant_id, 'activate_plan', jsonb_build_object(
        'plan', p_plan_id, 'cycle', p_billing_cycle, 'period_end', v_end, 'amount', p_amount,
        'method', p_method, 'payment_id', p_payment_id,
        'before', jsonb_build_object('status', v_before->>'status', 'plan', v_before->>'plan')));
END $$;


-- ---------------------------------------------------------------------------
-- Seat limit also applies when RE-ACTIVATING a deactivated user
-- (deactivated users do not count, so reactivation could bypass the limit).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_seat_limit_on_reactivate()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit INT; v_used INT;
BEGIN
    IF coalesce(NEW.is_active, TRUE) AND NOT coalesce(OLD.is_active, TRUE) THEN
        SELECT seat_limit INTO v_limit FROM public.tenants WHERE id = NEW.tenant_id;
        SELECT count(*) INTO v_used FROM public.profiles
        WHERE tenant_id = NEW.tenant_id AND coalesce(is_active, TRUE) AND id <> NEW.id;
        IF v_limit IS NOT NULL AND v_used >= v_limit THEN
            RAISE EXCEPTION 'seat limit reached (%)', v_limit USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_seat_limit_on_reactivate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_seat_limit_on_reactivate ON public.profiles;
CREATE TRIGGER profiles_seat_limit_on_reactivate
    BEFORE UPDATE OF is_active ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.enforce_seat_limit_on_reactivate();
