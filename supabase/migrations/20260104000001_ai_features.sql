-- =============================================================================
--  Migration : 20260104000001_ai_features.sql
--  AI layer (Gemini) — Phase 1
--
--  1. plans.ai_monthly_limit      AI requests per tenant per month (NULL = unlimited)
--  2. ai_usage                    per-tenant monthly counters (RPC access only)
--  3. ai_consume() / ai_record_tokens() / get_my_ai_usage()
--     Quota is reserved atomically BEFORE calling the model, so concurrent
--     requests can never exceed the limit.
--  4. lead_ai_insights            stored AI analysis of a lead (summary, interest,
--                                 next step). Visible to whoever can see the lead.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Plan limits
-- ---------------------------------------------------------------------------
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS ai_monthly_limit INTEGER
    CHECK (ai_monthly_limit IS NULL OR ai_monthly_limit >= 0);
COMMENT ON COLUMN public.plans.ai_monthly_limit IS 'AI requests per tenant per calendar month (UTC). NULL = unlimited, 0 = disabled.';

UPDATE public.plans SET ai_monthly_limit = CASE id
    WHEN 'trial'    THEN 50
    WHEN 'starter'  THEN 300
    WHEN 'growth'   THEN 1000
    WHEN 'business' THEN 3000
    WHEN 'internal' THEN NULL
    ELSE ai_monthly_limit END;

-- ---------------------------------------------------------------------------
-- 2. Usage counters
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_usage (
    tenant_id      UUID    NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    period         DATE    NOT NULL,                 -- first day of the month (UTC)
    requests       INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0),
    prompt_tokens  BIGINT  NOT NULL DEFAULT 0,
    output_tokens  BIGINT  NOT NULL DEFAULT 0,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, period)
);
COMMENT ON TABLE public.ai_usage IS 'AI usage per tenant per month. No direct access: use ai_consume / get_my_ai_usage.';
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;      -- no policies = no direct access
REVOKE ALL ON public.ai_usage FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public._ai_period()
RETURNS DATE LANGUAGE sql STABLE AS $$
    SELECT date_trunc('month', (NOW() AT TIME ZONE 'UTC'))::date;
$$;

CREATE OR REPLACE FUNCTION public._ai_tenant_limit(p_tenant UUID)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT pl.ai_monthly_limit
    FROM public.tenants t LEFT JOIN public.plans pl ON pl.id = t.plan
    WHERE t.id = p_tenant;
$$;

-- Reserve one AI request for the caller's workspace.
-- Returns allowed = false (and does not count) when the monthly limit is reached.
CREATE OR REPLACE FUNCTION public.ai_consume()
RETURNS TABLE (allowed BOOLEAN, used INTEGER, monthly_limit INTEGER)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_tenant UUID := public.current_tenant_id();
    v_limit  INTEGER;
    v_period DATE := public._ai_period();
    v_used   INTEGER;
BEGIN
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
    END IF;
    v_limit := public._ai_tenant_limit(v_tenant);

    IF v_limit IS NOT NULL AND v_limit <= 0 THEN
        SELECT u.requests INTO v_used FROM public.ai_usage u WHERE u.tenant_id = v_tenant AND u.period = v_period;
        RETURN QUERY SELECT FALSE, COALESCE(v_used, 0), v_limit;
        RETURN;
    END IF;

    INSERT INTO public.ai_usage AS u (tenant_id, period, requests)
    VALUES (v_tenant, v_period, 1)
    ON CONFLICT (tenant_id, period) DO UPDATE
        SET requests = u.requests + 1, updated_at = NOW()
        WHERE v_limit IS NULL OR u.requests < v_limit
    RETURNING u.requests INTO v_used;

    IF v_used IS NULL THEN                       -- limit reached: row not updated
        SELECT u.requests INTO v_used FROM public.ai_usage u WHERE u.tenant_id = v_tenant AND u.period = v_period;
        RETURN QUERY SELECT FALSE, v_used, v_limit;
    ELSE
        RETURN QUERY SELECT TRUE, v_used, v_limit;
    END IF;
END $$;

-- Give back a reserved request when the model call failed on our side.
CREATE OR REPLACE FUNCTION public.ai_refund()
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tenant UUID := public.current_tenant_id();
BEGIN
    IF v_tenant IS NULL THEN RETURN; END IF;
    UPDATE public.ai_usage SET requests = GREATEST(requests - 1, 0), updated_at = NOW()
    WHERE tenant_id = v_tenant AND period = public._ai_period();
END $$;

-- Add token counts for the caller's workspace (reporting / cost tracking).
CREATE OR REPLACE FUNCTION public.ai_record_tokens(p_prompt INTEGER, p_output INTEGER)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tenant UUID := public.current_tenant_id();
BEGIN
    IF v_tenant IS NULL THEN RETURN; END IF;
    UPDATE public.ai_usage
    SET prompt_tokens = prompt_tokens + GREATEST(COALESCE(p_prompt, 0), 0),
        output_tokens = output_tokens + GREATEST(COALESCE(p_output, 0), 0),
        updated_at = NOW()
    WHERE tenant_id = v_tenant AND period = public._ai_period();
END $$;

CREATE OR REPLACE FUNCTION public.get_my_ai_usage()
RETURNS TABLE (used INTEGER, monthly_limit INTEGER, period DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_tenant UUID := public.current_tenant_id();
    v_period DATE := public._ai_period();
BEGIN
    IF v_tenant IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT COALESCE((SELECT u.requests FROM public.ai_usage u WHERE u.tenant_id = v_tenant AND u.period = v_period), 0),
           public._ai_tenant_limit(v_tenant),
           v_period;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Stored lead insights
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_ai_insights (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    lead_id          UUID        NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    summary          TEXT        NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 4000),
    interest         TEXT        NOT NULL CHECK (interest IN ('hot', 'warm', 'cold')),
    interest_reason  TEXT        CHECK (interest_reason IS NULL OR char_length(interest_reason) <= 1000),
    next_step        TEXT        CHECK (next_step IS NULL OR char_length(next_step) <= 1000),
    model            TEXT,
    created_by       UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_ai_insights_lead ON public.lead_ai_insights (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_ai_insights_tenant ON public.lead_ai_insights (tenant_id);

-- tenant_id always comes from the lead (client value ignored); no moves.
CREATE OR REPLACE FUNCTION public.lead_ai_insights_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tenant UUID;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'lead_ai_insights rows are immutable';
    END IF;
    SELECT l.tenant_id INTO v_tenant FROM public.leads l WHERE l.id = NEW.lead_id;
    IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'lead not found';
    END IF;
    NEW.tenant_id := v_tenant;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.lead_ai_insights_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aaa_lead_ai_insights_guard ON public.lead_ai_insights;
CREATE TRIGGER aaa_lead_ai_insights_guard BEFORE INSERT OR UPDATE ON public.lead_ai_insights
    FOR EACH ROW EXECUTE FUNCTION public.lead_ai_insights_guard();

ALTER TABLE public.lead_ai_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.lead_ai_insights;
CREATE POLICY tenant_isolation ON public.lead_ai_insights AS RESTRICTIVE FOR ALL TO public
    USING (tenant_id = (SELECT public.current_tenant_id()))
    WITH CHECK (tenant_id = (SELECT public.current_tenant_id()));

-- Visible to anyone who can see the lead (leads RLS applies inside EXISTS).
DROP POLICY IF EXISTS lead_ai_insights_select ON public.lead_ai_insights;
CREATE POLICY lead_ai_insights_select ON public.lead_ai_insights FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id));

-- Created by the signed-in user, for a lead they can see.
DROP POLICY IF EXISTS lead_ai_insights_insert ON public.lead_ai_insights;
CREATE POLICY lead_ai_insights_insert ON public.lead_ai_insights FOR INSERT TO authenticated
    WITH CHECK (created_by = auth.uid() AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = lead_id));

-- No UPDATE / DELETE for users (history is kept; rows go when the lead is deleted).
GRANT SELECT, INSERT ON public.lead_ai_insights TO authenticated;
REVOKE UPDATE, DELETE ON public.lead_ai_insights FROM authenticated, anon;

-- ---------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._ai_period() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._ai_tenant_limit(UUID) FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'public.ai_consume()',
        'public.ai_refund()',
        'public.ai_record_tokens(integer, integer)',
        'public.get_my_ai_usage()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END LOOP;
END $$;
