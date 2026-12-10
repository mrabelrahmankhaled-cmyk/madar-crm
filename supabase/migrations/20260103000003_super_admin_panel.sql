-- =============================================================================
--  Migration : 20260103000003_super_admin_panel.sql
--  Phase 2.3 : data the /super-admin panel needs
--   * payment_records.rejection_reason  (shown to the tenant admin in /billing)
--   * admin_list_payments() now returns the tenant's contact details
--   * admin_list_audit_log() for the read-only activity tab
-- =============================================================================

ALTER TABLE public.payment_records ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Superseded requests: give them a readable reason too.
UPDATE public.payment_records
SET rejection_reason = 'تم استبداله بطلب أحدث'
WHERE status = 'rejected' AND rejection_reason IS NULL AND notes LIKE '%superseded by a newer request%';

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
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown plan %', p_plan_id; END IF;
    IF p_billing_cycle NOT IN ('monthly', 'yearly') THEN RAISE EXCEPTION 'invalid billing cycle'; END IF;
    IF p_method NOT IN ('bank_transfer', 'instapay', 'cash', 'other') THEN
        RAISE EXCEPTION 'invalid payment method';
    END IF;

    UPDATE public.payment_records
    SET status = 'rejected',
        rejection_reason = 'تم استبداله بطلب أحدث',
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

CREATE OR REPLACE FUNCTION public.admin_reject_payment(p_payment_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tenant UUID;
BEGIN
    PERFORM public._assert_platform_admin();
    IF coalesce(trim(p_reason), '') = '' THEN
        RAISE EXCEPTION 'a rejection reason is required';
    END IF;
    UPDATE public.payment_records
    SET status = 'rejected', confirmed_by = auth.uid(), confirmed_at = NOW(),
        rejection_reason = left(trim(p_reason), 500)
    WHERE id = p_payment_id AND status = 'pending'
    RETURNING tenant_id INTO v_tenant;
    IF v_tenant IS NULL THEN RAISE EXCEPTION 'no pending payment with that id'; END IF;
    PERFORM public._platform_log(v_tenant, 'reject_payment',
        jsonb_build_object('payment_id', p_payment_id, 'reason', left(trim(p_reason), 500)));
END $$;

-- Return type changes -> drop and recreate.
DROP FUNCTION IF EXISTS public.admin_list_payments(TEXT);
CREATE FUNCTION public.admin_list_payments(p_status TEXT DEFAULT NULL)
RETURNS TABLE (
    id UUID, tenant_id UUID, tenant_name TEXT, tenant_status TEXT, current_plan TEXT,
    plan_id TEXT, billing_cycle TEXT, amount NUMERIC, currency TEXT, method TEXT,
    reference TEXT, notes TEXT, status TEXT, rejection_reason TEXT, period_end TIMESTAMPTZ,
    requested_by_name TEXT, contact_name TEXT, contact_email TEXT, contact_phone TEXT,
    created_at TIMESTAMPTZ, confirmed_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    SELECT r.id, r.tenant_id, t.name, t.status, t.plan,
           r.plan_id, r.billing_cycle, r.amount, r.currency, r.method,
           r.reference, r.notes, r.status, r.rejection_reason, r.period_end,
           p.full_name, t.contact_name, t.contact_email, t.contact_phone,
           r.created_at, r.confirmed_at
    FROM public.payment_records r
    JOIN public.tenants t ON t.id = r.tenant_id
    LEFT JOIN public.profiles p ON p.id = r.requested_by
    WHERE p_status IS NULL OR r.status = p_status
    ORDER BY r.created_at DESC
    LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_audit_log(p_limit INTEGER DEFAULT 200)
RETURNS TABLE (
    id UUID, created_at TIMESTAMPTZ, action TEXT, details JSONB,
    tenant_id UUID, tenant_name TEXT, actor_id UUID, actor_email TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    SELECT a.id, a.created_at, a.action, a.details, a.tenant_id, t.name, a.actor_id, u.email::text
    FROM public.platform_audit_log a
    LEFT JOIN public.tenants t ON t.id = a.tenant_id
    LEFT JOIN auth.users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC
    LIMIT LEAST(GREATEST(coalesce(p_limit, 200), 1), 1000);
END $$;

DO $$
DECLARE f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY['public.admin_list_payments(text)', 'public.admin_list_audit_log(integer)',
                             'public.admin_reject_payment(uuid, text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END LOOP;
END $$;
