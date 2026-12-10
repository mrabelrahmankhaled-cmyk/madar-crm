-- =============================================================================
--  Migration : 20260103000001_billing_and_platform_admin.sql
--  Phase 2.1 : plans, manual billing, platform (super) admins, audit
--
--  Design
--  ------
--  * `tenants` stays the single source of truth for access (status, plan,
--    seat_limit, trial_ends_at). current_tenant_id() and the seat check in
--    handle_new_user() already read it, so nothing else has to change.
--  * `plans`            : seat-tier catalogue (no lead limits). Prices may be
--                         NULL until set ("contact us").
--  * `payment_records`  : tenant admins file a PENDING request (bank transfer /
--                         InstaPay reference); a platform admin confirms it,
--                         which activates the plan. Ready for an online gateway
--                         later (method = 'online', gateway_ref).
--  * `platform_admins`  : who owns the SaaS. Completely separate from tenant roles.
--  * `platform_audit_log`: every action a platform admin takes on a tenant.
--  * All platform actions are SECURITY DEFINER RPCs that check
--    is_platform_admin() first. Tenants can never write tenants/plans/admin data.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 0. Security parity with the client production fixes
-- ---------------------------------------------------------------------------
-- 0a. whatsapp_media: no anonymous listing (public URLs keep working).
DROP POLICY IF EXISTS "Public Access for whatsapp_media" ON storage.objects;
DROP POLICY IF EXISTS "whatsapp_media read for signed-in users" ON storage.objects;
CREATE POLICY "whatsapp_media read for signed-in users"
    ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'whatsapp_media');

-- 0b. Per-user permission overrides: manage_roles (or ADMIN) only, never on yourself.
DROP POLICY IF EXISTS rbac_insert ON public.user_permissions;
DROP POLICY IF EXISTS rbac_update ON public.user_permissions;
DROP POLICY IF EXISTS rbac_delete ON public.user_permissions;
CREATE POLICY rbac_insert ON public.user_permissions FOR INSERT TO authenticated
    WITH CHECK ((public.has_permission('manage_roles') OR public.current_user_role() = 'ADMIN')
                AND (user_id <> auth.uid() OR public.current_user_role() = 'ADMIN'));
CREATE POLICY rbac_update ON public.user_permissions FOR UPDATE TO authenticated
    USING ((public.has_permission('manage_roles') OR public.current_user_role() = 'ADMIN')
           AND (user_id <> auth.uid() OR public.current_user_role() = 'ADMIN'))
    WITH CHECK ((public.has_permission('manage_roles') OR public.current_user_role() = 'ADMIN')
                AND (user_id <> auth.uid() OR public.current_user_role() = 'ADMIN'));
CREATE POLICY rbac_delete ON public.user_permissions FOR DELETE TO authenticated
    USING ((public.has_permission('manage_roles') OR public.current_user_role() = 'ADMIN')
           AND (user_id <> auth.uid() OR public.current_user_role() = 'ADMIN'));

-- ---------------------------------------------------------------------------
-- 1. Plans (seat tiers)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
    id              TEXT PRIMARY KEY,                 -- 'trial', 'starter', ...
    name_ar         TEXT NOT NULL,
    name_en         TEXT NOT NULL,
    seat_limit      INTEGER NOT NULL CHECK (seat_limit > 0),
    price_monthly   NUMERIC(12,2),                    -- NULL = not set yet / contact us
    price_yearly    NUMERIC(12,2),
    currency        TEXT NOT NULL DEFAULT 'EGP',
    is_public       BOOLEAN NOT NULL DEFAULT TRUE,    -- shown on pricing / billing pages
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,    -- can be assigned
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.plans IS 'Seat-tier plans. Edit prices here (or from the super-admin panel).';

INSERT INTO public.plans (id, name_ar, name_en, seat_limit, is_public, sort_order) VALUES
    ('trial',    'تجربة مجانية', 'Free trial', 5,  FALSE, 0),
    ('starter',  'الأساسية',      'Starter',    5,  TRUE,  1),
    ('growth',   'النمو',         'Growth',     15, TRUE,  2),
    ('business', 'الأعمال',       'Business',   35, TRUE,  3),
    ('internal', 'داخلي',         'Internal',   1,  FALSE, 99)
ON CONFLICT (id) DO NOTHING;

-- Plan of the caller's tenant (definer: anon has no access to tenants).
CREATE OR REPLACE FUNCTION public.current_tenant_plan()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT t.plan FROM public.profiles p JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.id = auth.uid();
$$;
GRANT EXECUTE ON FUNCTION public.current_tenant_plan() TO anon, authenticated;

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_public_read ON public.plans;
CREATE POLICY plans_public_read ON public.plans
    FOR SELECT TO anon, authenticated
    USING (is_public OR id = (SELECT public.current_tenant_plan()));
GRANT SELECT ON public.plans TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tenant billing columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS billing_cycle       TEXT CHECK (billing_cycle IN ('monthly', 'yearly')),
    ADD COLUMN IF NOT EXISTS current_period_end  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS seat_limit_override INTEGER CHECK (seat_limit_override > 0),
    ADD COLUMN IF NOT EXISTS contact_name        TEXT,
    ADD COLUMN IF NOT EXISTS contact_email       TEXT,
    ADD COLUMN IF NOT EXISTS contact_phone       TEXT,
    ADD COLUMN IF NOT EXISTS industry            TEXT NOT NULL DEFAULT 'general';

-- past_due = paid period ended, still has access (grace) until suspended.
ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_status_check;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_status_check
    CHECK (status IN ('trial', 'active', 'past_due', 'suspended', 'cancelled'));

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_plan_fk;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_plan_fk
    FOREIGN KEY (plan) REFERENCES public.plans(id);

-- seat_limit is always derived: override if set, otherwise the plan's limit.
CREATE OR REPLACE FUNCTION public.tenants_sync_seat_limit()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    NEW.seat_limit := COALESCE(
        NEW.seat_limit_override,
        (SELECT seat_limit FROM public.plans WHERE id = NEW.plan),
        NEW.seat_limit);
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tenants_sync_seat_limit ON public.tenants;
CREATE TRIGGER tenants_sync_seat_limit
    BEFORE INSERT OR UPDATE OF plan, seat_limit_override, seat_limit ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.tenants_sync_seat_limit();

UPDATE public.tenants SET plan = plan;  -- re-derive for existing rows

-- Access rule now includes the past_due grace state.
CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p.tenant_id
    FROM public.profiles p
    JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.id = auth.uid()
      AND NOT t.is_template
      AND (
            t.status IN ('active', 'past_due')
         OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at > NOW()))
      );
$$;

-- ---------------------------------------------------------------------------
-- 3. Platform admins + audit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_admins (
    user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    note       TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;  -- no policies: invisible to API users
REVOKE ALL ON public.platform_admins FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.platform_audit_log (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id   UUID,
    tenant_id  UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    action     TEXT NOT NULL,
    details    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_platform_audit_tenant ON public.platform_audit_log (tenant_id, created_at DESC);
ALTER TABLE public.platform_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_audit_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid());
$$;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public._assert_platform_admin()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'platform admin only' USING ERRCODE = '42501';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public._platform_log(p_tenant UUID, p_action TEXT, p_details JSONB)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    INSERT INTO public.platform_audit_log (actor_id, tenant_id, action, details)
    VALUES (auth.uid(), p_tenant, p_action, COALESCE(p_details, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- 4. Payment records (manual now, gateway-ready)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_records (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    plan_id       TEXT NOT NULL REFERENCES public.plans(id),
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly')),
    amount        NUMERIC(12,2) CHECK (amount >= 0),
    currency      TEXT NOT NULL DEFAULT 'EGP',
    method        TEXT NOT NULL CHECK (method IN ('bank_transfer', 'instapay', 'cash', 'online', 'other')),
    reference     TEXT,            -- transfer ref / InstaPay ID / gateway transaction id
    notes         TEXT,
    status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
    period_start  TIMESTAMPTZ,
    period_end    TIMESTAMPTZ,
    requested_by  UUID,            -- tenant admin who filed the request
    confirmed_by  UUID,            -- platform admin
    confirmed_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_records_tenant ON public.payment_records (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_records_pending ON public.payment_records (status) WHERE status = 'pending';

ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_records FROM anon, authenticated;
GRANT SELECT ON public.payment_records TO authenticated;

-- Tenant members with manage_users/ADMIN can see their own tenant's billing history.
DROP POLICY IF EXISTS payment_records_tenant_read ON public.payment_records;
CREATE POLICY payment_records_tenant_read ON public.payment_records
    FOR SELECT TO authenticated
    USING (tenant_id = (SELECT public.current_tenant_id())
           AND (public.current_user_role() = 'ADMIN' OR public.has_permission('manage_users')));

-- Tenant admin: request an upgrade / renewal (the only way a tenant writes billing data).
-- Works even when the trial expired or the tenant is suspended, so they can pay to unlock.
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
    IF p_method NOT IN ('bank_transfer', 'instapay', 'cash', 'other') THEN
        RAISE EXCEPTION 'invalid payment method';  -- 'online' is reserved for the gateway webhook
    END IF;

    INSERT INTO public.payment_records (tenant_id, plan_id, billing_cycle, amount, currency,
                                        method, reference, notes, status, requested_by)
    VALUES (v_tenant, v_plan.id, p_billing_cycle,
            CASE p_billing_cycle WHEN 'yearly' THEN v_plan.price_yearly ELSE v_plan.price_monthly END,
            v_plan.currency, p_method, left(p_reference, 200), left(p_notes, 1000), 'pending', auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.request_plan_change(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. What the tenant sees about its own subscription (banner, paywall, /billing)
-- ---------------------------------------------------------------------------
-- Deliberately works for locked-out tenants too (that is when they need it most).
CREATE OR REPLACE FUNCTION public.get_my_subscription()
RETURNS TABLE (
    tenant_id          UUID,
    tenant_name        TEXT,
    status             TEXT,
    has_access         BOOLEAN,
    plan_id            TEXT,
    plan_name_ar       TEXT,
    billing_cycle      TEXT,
    trial_ends_at      TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    days_left          INTEGER,
    seats_used         INTEGER,
    seat_limit         INTEGER,
    is_tenant_admin    BOOLEAN,
    pending_request    BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        t.id, t.name, t.status,
        (public.current_tenant_id() IS NOT NULL),
        t.plan, pl.name_ar, t.billing_cycle, t.trial_ends_at, t.current_period_end,
        CASE
            WHEN t.status = 'trial' AND t.trial_ends_at IS NOT NULL
                THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM (t.trial_ends_at - NOW())) / 86400))::int
            WHEN t.current_period_end IS NOT NULL
                THEN GREATEST(0, CEIL(EXTRACT(EPOCH FROM (t.current_period_end - NOW())) / 86400))::int
        END,
        (SELECT count(*)::int FROM public.profiles x WHERE x.tenant_id = t.id AND coalesce(x.is_active, TRUE)),
        t.seat_limit,
        (p.role = 'ADMIN'),
        EXISTS (SELECT 1 FROM public.payment_records r WHERE r.tenant_id = t.id AND r.status = 'pending')
    FROM public.profiles p
    JOIN public.tenants t ON t.id = p.tenant_id
    LEFT JOIN public.plans pl ON pl.id = t.plan
    WHERE p.id = auth.uid() AND NOT t.is_template;
$$;
GRANT EXECUTE ON FUNCTION public.get_my_subscription() TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Platform-admin actions (every one is audited)
-- ---------------------------------------------------------------------------
-- Activate / change plan and record a payment in one step.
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

    UPDATE public.tenants
    SET status = 'active', plan = p_plan_id, billing_cycle = p_billing_cycle, current_period_end = v_end
    WHERE id = p_tenant_id;

    IF p_payment_id IS NOT NULL THEN
        UPDATE public.payment_records
        SET status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = NOW(),
            plan_id = p_plan_id, billing_cycle = p_billing_cycle,
            amount = COALESCE(p_amount, amount), period_start = NOW(), period_end = v_end
        WHERE id = p_payment_id AND tenant_id = p_tenant_id;
    ELSE
        INSERT INTO public.payment_records (tenant_id, plan_id, billing_cycle, amount, method, reference,
                                            status, period_start, period_end, confirmed_by, confirmed_at)
        VALUES (p_tenant_id, p_plan_id, p_billing_cycle, p_amount, p_method, p_reference,
                'confirmed', NOW(), v_end, auth.uid(), NOW());
    END IF;

    PERFORM public._platform_log(p_tenant_id, 'activate_plan', jsonb_build_object(
        'plan', p_plan_id, 'cycle', p_billing_cycle, 'period_end', v_end, 'amount', p_amount,
        'method', p_method, 'payment_id', p_payment_id,
        'before', jsonb_build_object('status', v_before->>'status', 'plan', v_before->>'plan')));
END $$;

CREATE OR REPLACE FUNCTION public.admin_reject_payment(p_payment_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tenant UUID;
BEGIN
    PERFORM public._assert_platform_admin();
    UPDATE public.payment_records
    SET status = 'rejected', confirmed_by = auth.uid(), confirmed_at = NOW(),
        notes = trim(both ' ' from coalesce(notes, '') || ' | rejected: ' || coalesce(p_reason, ''))
    WHERE id = p_payment_id AND status = 'pending'
    RETURNING tenant_id INTO v_tenant;
    IF v_tenant IS NULL THEN RAISE EXCEPTION 'no pending payment with that id'; END IF;
    PERFORM public._platform_log(v_tenant, 'reject_payment', jsonb_build_object('payment_id', p_payment_id, 'reason', p_reason));
END $$;

CREATE OR REPLACE FUNCTION public.admin_extend_trial(p_tenant_id UUID, p_days INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old TIMESTAMPTZ; v_new TIMESTAMPTZ;
BEGIN
    PERFORM public._assert_platform_admin();
    IF p_days IS NULL OR p_days < 1 OR p_days > 90 THEN RAISE EXCEPTION 'days must be 1..90'; END IF;
    SELECT trial_ends_at INTO v_old FROM public.tenants WHERE id = p_tenant_id AND NOT is_template;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown tenant'; END IF;
    -- Extend from today if the trial already ended, otherwise from the current end date.
    v_new := GREATEST(COALESCE(v_old, NOW()), NOW()) + make_interval(days => p_days);
    UPDATE public.tenants SET status = 'trial', trial_ends_at = v_new WHERE id = p_tenant_id;
    PERFORM public._platform_log(p_tenant_id, 'extend_trial',
        jsonb_build_object('days', p_days, 'from', v_old, 'to', v_new));
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_tenant_status(p_tenant_id UUID, p_status TEXT, p_reason TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old TEXT;
BEGIN
    PERFORM public._assert_platform_admin();
    IF p_status NOT IN ('active', 'past_due', 'suspended', 'cancelled') THEN
        RAISE EXCEPTION 'invalid status % (use admin_extend_trial for trials)', p_status;
    END IF;
    SELECT status INTO v_old FROM public.tenants WHERE id = p_tenant_id AND NOT is_template;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown tenant'; END IF;
    UPDATE public.tenants SET status = p_status WHERE id = p_tenant_id;
    PERFORM public._platform_log(p_tenant_id, 'set_status',
        jsonb_build_object('from', v_old, 'to', p_status, 'reason', p_reason));
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_seat_override(p_tenant_id UUID, p_seats INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old INTEGER;
BEGIN
    PERFORM public._assert_platform_admin();
    IF p_seats IS NOT NULL AND (p_seats < 1 OR p_seats > 10000) THEN RAISE EXCEPTION 'seats must be 1..10000'; END IF;
    SELECT seat_limit INTO v_old FROM public.tenants WHERE id = p_tenant_id AND NOT is_template;
    IF NOT FOUND THEN RAISE EXCEPTION 'unknown tenant'; END IF;
    UPDATE public.tenants SET seat_limit_override = p_seats WHERE id = p_tenant_id;  -- NULL = back to plan limit
    PERFORM public._platform_log(p_tenant_id, 'set_seat_override',
        jsonb_build_object('from', v_old, 'override', p_seats));
END $$;

-- Read-only directory for the super-admin panel.
CREATE OR REPLACE FUNCTION public.admin_list_tenants()
RETURNS TABLE (
    id UUID, name TEXT, status TEXT, plan TEXT, billing_cycle TEXT,
    trial_ends_at TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
    seats_used INTEGER, seat_limit INTEGER, seat_limit_override INTEGER,
    leads_count BIGINT, contact_name TEXT, contact_email TEXT, contact_phone TEXT,
    pending_payments INTEGER, created_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    SELECT t.id, t.name, t.status, t.plan, t.billing_cycle, t.trial_ends_at, t.current_period_end,
           (SELECT count(*)::int FROM public.profiles p WHERE p.tenant_id = t.id AND coalesce(p.is_active, TRUE)),
           t.seat_limit, t.seat_limit_override,
           (SELECT count(*) FROM public.leads l WHERE l.tenant_id = t.id AND l.deleted_at IS NULL),
           t.contact_name, t.contact_email, t.contact_phone,
           (SELECT count(*)::int FROM public.payment_records r WHERE r.tenant_id = t.id AND r.status = 'pending'),
           t.created_at
    FROM public.tenants t
    WHERE NOT t.is_template
    ORDER BY t.created_at DESC;
END $$;

-- Payment requests across all tenants (pending queue / history).
CREATE OR REPLACE FUNCTION public.admin_list_payments(p_status TEXT DEFAULT NULL)
RETURNS TABLE (
    id UUID, tenant_id UUID, tenant_name TEXT, plan_id TEXT, billing_cycle TEXT,
    amount NUMERIC, currency TEXT, method TEXT, reference TEXT, notes TEXT, status TEXT,
    period_end TIMESTAMPTZ, requested_by_name TEXT, created_at TIMESTAMPTZ, confirmed_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    SELECT r.id, r.tenant_id, t.name, r.plan_id, r.billing_cycle, r.amount, r.currency, r.method,
           r.reference, r.notes, r.status, r.period_end, p.full_name, r.created_at, r.confirmed_at
    FROM public.payment_records r
    JOIN public.tenants t ON t.id = r.tenant_id
    LEFT JOIN public.profiles p ON p.id = r.requested_by
    WHERE p_status IS NULL OR r.status = p_status
    ORDER BY r.created_at DESC
    LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.admin_platform_kpis()
RETURNS TABLE (
    tenants_total INTEGER, tenants_paying INTEGER, trials_active INTEGER,
    trials_ending_3d INTEGER, past_due INTEGER, suspended INTEGER,
    pending_payments INTEGER, mrr_egp NUMERIC
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM public._assert_platform_admin();
    RETURN QUERY
    SELECT
        count(*)::int,
        count(*) FILTER (WHERE t.status IN ('active', 'past_due'))::int,
        count(*) FILTER (WHERE t.status = 'trial' AND t.trial_ends_at > NOW())::int,
        count(*) FILTER (WHERE t.status = 'trial' AND t.trial_ends_at BETWEEN NOW() AND NOW() + INTERVAL '3 days')::int,
        count(*) FILTER (WHERE t.status = 'past_due')::int,
        count(*) FILTER (WHERE t.status = 'suspended')::int,
        (SELECT count(*)::int FROM public.payment_records WHERE status = 'pending'),
        COALESCE(sum(
            CASE WHEN t.status IN ('active', 'past_due') AND pl.currency = 'EGP' THEN
                CASE t.billing_cycle WHEN 'yearly' THEN pl.price_yearly / 12 ELSE pl.price_monthly END
            END), 0)
    FROM public.tenants t LEFT JOIN public.plans pl ON pl.id = t.plan
    WHERE NOT t.is_template;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Signup: keep company contact details; new tenants start on the trial plan
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_tenant  UUID := nullif(NEW.raw_app_meta_data->>'tenant_id', '')::uuid;
    v_role    public.app_role := 'SALES_REP';
    v_dyn     UUID := nullif(NEW.raw_app_meta_data->>'dynamic_role_id', '')::uuid;
    v_name    TEXT := coalesce(NEW.raw_user_meta_data->>'full_name', '');
    v_company TEXT := nullif(trim(coalesce(NEW.raw_user_meta_data->>'company_name', '')), '');
    v_seats   INT;
    v_used    INT;
    v_new     UUID;
BEGIN
    BEGIN
        IF nullif(NEW.raw_app_meta_data->>'role', '') IS NOT NULL THEN
            v_role := (NEW.raw_app_meta_data->>'role')::public.app_role;
        END IF;
    EXCEPTION WHEN invalid_text_representation THEN v_role := 'SALES_REP';
    END;

    IF v_tenant IS NOT NULL THEN
        SELECT seat_limit INTO v_seats FROM public.tenants WHERE id = v_tenant AND NOT is_template;
        IF NOT FOUND THEN RAISE EXCEPTION 'unknown tenant'; END IF;
        SELECT count(*) INTO v_used FROM public.profiles
        WHERE tenant_id = v_tenant AND coalesce(is_active, TRUE);
        IF v_used >= v_seats THEN
            RAISE EXCEPTION 'seat limit reached (%)', v_seats USING ERRCODE = 'P0001';
        END IF;
        INSERT INTO public.profiles (id, tenant_id, full_name, role, dynamic_role_id)
        VALUES (NEW.id, v_tenant, v_name, v_role, v_dyn);

    ELSIF v_company IS NOT NULL THEN
        v_new := public.provision_tenant(v_company, NEW.id, v_name);
        UPDATE public.tenants
        SET plan = 'trial',
            contact_name  = nullif(v_name, ''),
            contact_email = NEW.email,
            contact_phone = left(nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), ''), 30)
        WHERE id = v_new;
    ELSE
        RAISE EXCEPTION 'signup requires an invitation or a company name';
    END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 8. Privileges
-- ---------------------------------------------------------------------------
-- Billing/plan data is written ONLY through the definer RPCs above.
-- (Supabase grants ALL on new tables by default; RLS would silently match 0
--  rows, but we make the refusal explicit.)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.plans   FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.tenants FROM anon, authenticated;
REVOKE ALL ON public.tenants FROM anon;

-- ---------------------------------------------------------------------------
-- 8b. Function privileges: platform RPCs callable by signed-in users (they self-check),
--    internal helpers not callable at all.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._assert_platform_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._platform_log(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tenants_sync_seat_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'public.admin_activate_plan(uuid, text, text, timestamptz, numeric, text, text, uuid)',
        'public.admin_reject_payment(uuid, text)',
        'public.admin_extend_trial(uuid, integer)',
        'public.admin_set_tenant_status(uuid, text, text)',
        'public.admin_set_seat_override(uuid, integer)',
        'public.admin_list_tenants()',
        'public.admin_list_payments(text)',
        'public.admin_platform_kpis()'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END LOOP;
END $$;

-- First platform admin (run once, manually, with your own user id):
--   INSERT INTO public.platform_admins (user_id, note) VALUES ('<your-auth-user-id>', 'owner');
