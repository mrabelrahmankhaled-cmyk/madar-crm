-- =============================================================================
--  Migration : 20260102000001_saas_multi_tenancy.sql
--  Purpose   : Turn the single-company CRM into a multi-tenant SaaS.
--
--  Concepts
--  --------
--  * tenants      = a paying customer account (one subscribing organisation).
--  * companies    = UNCHANGED: still the top level of a tenant's internal
--                   org chart (company -> country -> branch -> team).
--  * Every business table gets tenant_id NOT NULL.
--  * Isolation is enforced by RESTRICTIVE RLS policies, so every existing
--    permissive policy keeps working but is now AND-ed with
--    "tenant_id = current_tenant_id()".
--  * A BEFORE INSERT/UPDATE trigger fills tenant_id automatically (from the
--    signed-in user or the parent row) and blocks cross-tenant references and
--    tenant_id changes. This also covers service-role writes.
--  * A hidden "template" tenant holds default roles / fields / settings that
--    are cloned into each new tenant by provision_tenant().
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tenants
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenants (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name           TEXT NOT NULL,
    slug           TEXT UNIQUE,
    status         TEXT NOT NULL DEFAULT 'trial'
                   CHECK (status IN ('trial', 'active', 'suspended', 'cancelled')),
    plan           TEXT NOT NULL DEFAULT 'trial',
    seat_limit     INTEGER NOT NULL DEFAULT 5 CHECK (seat_limit > 0),
    trial_ends_at  TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '14 days'),
    is_template    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.tenants IS 'SaaS customer accounts. Each row is one subscribing organisation.';

-- The template tenant: owns the default configuration that new tenants copy.
-- It can never be logged into (current_tenant_id() ignores it).
INSERT INTO public.tenants (id, name, slug, status, plan, seat_limit, trial_ends_at, is_template)
VALUES ('00000000-0000-0000-0000-000000000000', 'Template', 'template', 'active', 'internal', 1, NULL, TRUE)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. tenant_id on every business table (backfilled to the template tenant)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'profiles', 'leads', 'system_fields', 'system_settings',
        'roles', 'role_permissions', 'user_permissions',
        'audit_logs', 'sys_audit_logs', 'call_logs', 'lead_notes', 'lead_tasks',
        'notifications', 'companies', 'countries', 'branches', 'teams',
        'phone_accounts', 'user_access', 'chats', 'messages',
        'wa_accounts', 'wa_conversations', 'wa_messages'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS tenant_id UUID', t);
        EXECUTE format(
            'UPDATE public.%I SET tenant_id = %L WHERE tenant_id IS NULL',
            t, '00000000-0000-0000-0000-000000000000');
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN tenant_id SET NOT NULL', t);
        EXECUTE format(
            'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) '
            'REFERENCES public.tenants(id) ON DELETE CASCADE', t, t || '_tenant_fk');
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id)', 'idx_' || t || '_tenant', t);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;

-- Marks which template role a tenant owner receives.
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS is_owner_role BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE public.roles SET is_owner_role = TRUE
WHERE tenant_id = '00000000-0000-0000-0000-000000000000' AND name = 'الرئيس التنفيذي';

-- ---------------------------------------------------------------------------
-- 3. Uniqueness becomes per-tenant
-- ---------------------------------------------------------------------------
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS uq_leads_unified_phone;
ALTER TABLE public.leads ADD CONSTRAINT uq_leads_tenant_unified_phone UNIQUE (tenant_id, unified_phone);

ALTER TABLE public.system_fields DROP CONSTRAINT IF EXISTS uq_system_fields_module_field_name;
ALTER TABLE public.system_fields
    ADD CONSTRAINT uq_system_fields_tenant_module_field UNIQUE (tenant_id, module, field_name);

ALTER TABLE public.roles DROP CONSTRAINT IF EXISTS roles_name_key;
ALTER TABLE public.roles ADD CONSTRAINT uq_roles_tenant_name UNIQUE (tenant_id, name);

ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_key_key;
ALTER TABLE public.system_settings ADD CONSTRAINT uq_system_settings_tenant_key UNIQUE (tenant_id, key);

-- Phone numbers / Meta IDs stay globally unique on purpose: one WhatsApp
-- number can belong to only one tenant, and the webhook routes by them.

-- ---------------------------------------------------------------------------
-- 4. Who is the current tenant?
-- ---------------------------------------------------------------------------
-- Returns NULL (=> no access to anything) when the user has no profile, belongs
-- to the template, or the tenant is suspended/cancelled or its trial expired.
CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT p.tenant_id
    FROM public.profiles p
    JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.id = auth.uid()
      AND NOT t.is_template
      AND (
            t.status = 'active'
         OR (t.status = 'trial' AND (t.trial_ends_at IS NULL OR t.trial_ends_at > NOW()))
      );
$$;
COMMENT ON FUNCTION public.current_tenant_id() IS
    'Tenant of the signed-in user, or NULL when the account is not allowed in.';

-- ---------------------------------------------------------------------------
-- 5. tenant_guard trigger: fill tenant_id, block cross-tenant links & moves
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tenant_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_parent  UUID;   -- tenant implied by the parent row(s)
    v_other   UUID;
    v_json    JSONB := to_jsonb(NEW);
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
        RAISE EXCEPTION 'tenant_id cannot be changed (table %)', TG_TABLE_NAME
            USING ERRCODE = '42501';
    END IF;

    -- Tenant implied by the row's parent -------------------------------------
    CASE TG_TABLE_NAME
        WHEN 'leads' THEN
            SELECT tenant_id INTO v_parent FROM public.profiles WHERE id = NEW.owner_id;
        WHEN 'lead_notes', 'call_logs' THEN
            SELECT tenant_id INTO v_parent FROM public.leads WHERE id = NEW.lead_id;
        WHEN 'lead_tasks' THEN
            SELECT tenant_id INTO v_parent FROM public.leads WHERE id = NEW.lead_id;
            SELECT tenant_id INTO v_other  FROM public.profiles WHERE id = NEW.owner_id;
        WHEN 'notifications', 'user_permissions' THEN
            SELECT tenant_id INTO v_parent FROM public.profiles WHERE id = NEW.user_id;
        WHEN 'role_permissions' THEN
            SELECT tenant_id INTO v_parent FROM public.roles WHERE id = NEW.role_id;
        WHEN 'countries' THEN
            SELECT tenant_id INTO v_parent FROM public.companies WHERE id = NEW.company_id;
        WHEN 'branches' THEN
            SELECT tenant_id INTO v_parent FROM public.countries WHERE id = NEW.country_id;
        WHEN 'teams' THEN
            SELECT tenant_id INTO v_parent FROM public.branches WHERE id = NEW.branch_id;
        WHEN 'user_access' THEN
            SELECT tenant_id INTO v_parent FROM public.phone_accounts WHERE id = NEW.phone_account_id;
            SELECT tenant_id INTO v_other  FROM public.profiles WHERE id = NEW.user_id;
        WHEN 'chats' THEN
            SELECT tenant_id INTO v_parent FROM public.phone_accounts WHERE id = NEW.phone_account_id;
            SELECT tenant_id INTO v_other  FROM public.leads WHERE id = NEW.lead_id;
        WHEN 'messages' THEN
            SELECT tenant_id INTO v_parent FROM public.chats WHERE id = NEW.chat_id;
        WHEN 'wa_conversations' THEN
            SELECT tenant_id INTO v_parent FROM public.wa_accounts WHERE id = NEW.wa_account_id;
            SELECT tenant_id INTO v_other  FROM public.leads WHERE id = NEW.lead_id;
        WHEN 'wa_messages' THEN
            SELECT tenant_id INTO v_parent FROM public.wa_conversations WHERE id = NEW.conversation_id;
        WHEN 'profiles' THEN
            -- every org-chart / role link must stay inside the tenant
            SELECT tenant_id INTO v_other FROM public.roles WHERE id = NEW.dynamic_role_id;
            IF v_other IS NOT NULL AND NEW.tenant_id IS NOT NULL AND v_other <> NEW.tenant_id THEN
                RAISE EXCEPTION 'cross-tenant role reference' USING ERRCODE = '42501';
            END IF;
            v_other := NULL;
            SELECT tenant_id INTO v_other FROM public.teams WHERE id = NEW.team_id;
            IF v_other IS NOT NULL AND NEW.tenant_id IS NOT NULL AND v_other <> NEW.tenant_id THEN
                RAISE EXCEPTION 'cross-tenant team reference' USING ERRCODE = '42501';
            END IF;
            v_other := NULL;
            SELECT tenant_id INTO v_other FROM public.branches WHERE id = NEW.branch_id;
            IF v_other IS NOT NULL AND NEW.tenant_id IS NOT NULL AND v_other <> NEW.tenant_id THEN
                RAISE EXCEPTION 'cross-tenant branch reference' USING ERRCODE = '42501';
            END IF;
            v_other := NULL;
            SELECT tenant_id INTO v_other FROM public.countries WHERE id = NEW.country_id;
        WHEN 'audit_logs' THEN
            v_parent := COALESCE(
                (v_json #>> '{details,new,tenant_id}')::uuid,
                (v_json #>> '{details,old,tenant_id}')::uuid);
        WHEN 'sys_audit_logs' THEN
            v_parent := COALESCE(
                (v_json #>> '{new_data,tenant_id}')::uuid,
                (v_json #>> '{old_data,tenant_id}')::uuid);
        ELSE
            v_parent := NULL;
    END CASE;

    -- Fill tenant_id when the caller did not provide it -----------------------
    IF NEW.tenant_id IS NULL THEN
        NEW.tenant_id := COALESCE(v_parent, v_other, public.current_tenant_id());
    END IF;

    IF NEW.tenant_id IS NULL THEN
        RAISE EXCEPTION 'tenant_id is required for % (no signed-in tenant and no parent row)', TG_TABLE_NAME
            USING ERRCODE = '23502';
    END IF;

    -- Reject links to rows of another tenant ----------------------------------
    IF (v_parent IS NOT NULL AND v_parent <> NEW.tenant_id)
       OR (v_other IS NOT NULL AND v_other <> NEW.tenant_id) THEN
        RAISE EXCEPTION 'cross-tenant reference rejected on %', TG_TABLE_NAME
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'profiles', 'leads', 'system_fields', 'system_settings',
        'roles', 'role_permissions', 'user_permissions',
        'audit_logs', 'sys_audit_logs', 'call_logs', 'lead_notes', 'lead_tasks',
        'notifications', 'companies', 'countries', 'branches', 'teams',
        'phone_accounts', 'user_access', 'chats', 'messages',
        'wa_accounts', 'wa_conversations', 'wa_messages'
    ]
    LOOP
        -- "aaa_" prefix: BEFORE triggers fire alphabetically; run this first.
        EXECUTE format('DROP TRIGGER IF EXISTS aaa_tenant_guard ON public.%I', t);
        EXECUTE format(
            'CREATE TRIGGER aaa_tenant_guard BEFORE INSERT OR UPDATE ON public.%I '
            'FOR EACH ROW EXECUTE FUNCTION public.tenant_guard()', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Restrictive RLS: nothing is visible outside the caller's tenant
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'profiles', 'leads', 'system_fields', 'system_settings',
        'roles', 'role_permissions', 'user_permissions',
        'audit_logs', 'sys_audit_logs', 'call_logs', 'lead_notes', 'lead_tasks',
        'notifications', 'companies', 'countries', 'branches', 'teams',
        'phone_accounts', 'user_access', 'chats', 'messages',
        'wa_accounts', 'wa_conversations', 'wa_messages'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON public.%I AS RESTRICTIVE FOR ALL TO public '
            'USING (tenant_id = (SELECT public.current_tenant_id())) '
            'WITH CHECK (tenant_id = (SELECT public.current_tenant_id()))', t);
    END LOOP;
END $$;

-- Tenants: a member can read their own tenant row; writes are service-role only.
DROP POLICY IF EXISTS tenants_select_own ON public.tenants;
CREATE POLICY tenants_select_own ON public.tenants
    FOR SELECT TO authenticated
    USING (id = (SELECT public.current_tenant_id()));

-- Permissions are a global catalogue; tenants may read it but never change it.
DROP POLICY IF EXISTS rbac_insert ON public.permissions;
DROP POLICY IF EXISTS rbac_update ON public.permissions;
DROP POLICY IF EXISTS rbac_delete ON public.permissions;

-- The Meta access token must not be readable by every employee.
DROP POLICY IF EXISTS "Enable read access for all authenticated users on wa_accounts" ON public.wa_accounts;
DROP POLICY IF EXISTS wa_accounts_select_managers ON public.wa_accounts;
CREATE POLICY wa_accounts_select_managers ON public.wa_accounts
    FOR SELECT TO authenticated
    USING (public.is_wa_super_admin());

-- ---------------------------------------------------------------------------
-- 7. SECURITY DEFINER functions bypass RLS, so they filter by tenant themselves
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_users_in_my_scope(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant      UUID := public.current_tenant_id();
    v_team_id     UUID;
    v_branch_id   UUID;
    v_country_id  UUID;
    v_scope_level TEXT;
BEGIN
    IF v_tenant IS NULL THEN
        RETURN;
    END IF;

    SELECT p.team_id, p.branch_id, p.country_id, r.scope_level
    INTO v_team_id, v_branch_id, v_country_id, v_scope_level
    FROM public.profiles p
    LEFT JOIN public.roles r ON p.dynamic_role_id = r.id
    WHERE p.id = p_user_id AND p.tenant_id = v_tenant;

    IF NOT FOUND THEN
        RETURN;  -- the requested user is not in my tenant
    END IF;

    IF v_team_id IS NOT NULL THEN
        SELECT t.branch_id, b.country_id INTO v_branch_id, v_country_id
        FROM public.teams t JOIN public.branches b ON b.id = t.branch_id
        WHERE t.id = v_team_id;
    ELSIF v_branch_id IS NOT NULL THEN
        SELECT country_id INTO v_country_id FROM public.branches WHERE id = v_branch_id;
    END IF;

    IF v_scope_level = 'ALL' OR public.has_permission('scope_all') THEN
        RETURN QUERY SELECT id FROM public.profiles WHERE tenant_id = v_tenant;

    ELSIF v_scope_level = 'COUNTRY' OR public.has_permission('scope_country') THEN
        IF v_country_id IS NOT NULL THEN
            RETURN QUERY
            SELECT p.id
            FROM public.profiles p
            LEFT JOIN public.teams t ON t.id = p.team_id
            LEFT JOIN public.branches b ON b.id = p.branch_id OR b.id = t.branch_id
            WHERE p.tenant_id = v_tenant
              AND (p.country_id = v_country_id OR b.country_id = v_country_id);
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'BRANCH' OR public.has_permission('scope_branch') THEN
        IF v_branch_id IS NOT NULL THEN
            RETURN QUERY
            SELECT p.id
            FROM public.profiles p
            LEFT JOIN public.teams t ON t.id = p.team_id
            WHERE p.tenant_id = v_tenant
              AND (p.branch_id = v_branch_id OR t.branch_id = v_branch_id);
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'TEAM' OR public.has_permission('scope_team') THEN
        IF v_team_id IS NOT NULL THEN
            RETURN QUERY SELECT p.id FROM public.profiles p
                         WHERE p.tenant_id = v_tenant AND p.team_id = v_team_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSE
        RETURN NEXT p_user_id;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_transfer_users_in_my_scope(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant       UUID := public.current_tenant_id();
    v_team_id      UUID;
    v_branch_id    UUID;
    v_country_id   UUID;
    v_scope_level  TEXT;
    v_legacy_role  TEXT;
    v_can_transfer BOOLEAN;
BEGIN
    IF v_tenant IS NULL THEN
        RETURN;
    END IF;

    SELECT p.team_id, r.scope_level, p.role INTO v_team_id, v_scope_level, v_legacy_role
    FROM public.profiles p
    LEFT JOIN public.roles r ON p.dynamic_role_id = r.id
    WHERE p.id = p_user_id AND p.tenant_id = v_tenant;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_can_transfer := public.has_permission('transfer_leads');

    IF v_scope_level = 'ALL' OR public.has_permission('scope_all') OR v_legacy_role IN ('ADMIN', 'CEO') THEN
        RETURN QUERY SELECT id FROM public.profiles WHERE tenant_id = v_tenant;

    ELSIF v_scope_level = 'COUNTRY' OR public.has_permission('scope_country') THEN
        IF v_team_id IS NOT NULL THEN
            SELECT b.country_id INTO v_country_id
            FROM public.teams t JOIN public.branches b ON b.id = t.branch_id
            WHERE t.id = v_team_id;

            RETURN QUERY
            SELECT p.id
            FROM public.profiles p
            JOIN public.teams t ON t.id = p.team_id
            JOIN public.branches b ON b.id = t.branch_id
            WHERE p.tenant_id = v_tenant AND b.country_id = v_country_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'BRANCH' OR public.has_permission('scope_branch')
          OR (v_can_transfer AND v_team_id IS NOT NULL) THEN
        IF v_team_id IS NOT NULL THEN
            SELECT t.branch_id INTO v_branch_id FROM public.teams t WHERE t.id = v_team_id;

            RETURN QUERY
            SELECT p.id
            FROM public.profiles p JOIN public.teams t ON t.id = p.team_id
            WHERE p.tenant_id = v_tenant AND t.branch_id = v_branch_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'TEAM' OR public.has_permission('scope_team') THEN
        IF v_team_id IS NOT NULL THEN
            RETURN QUERY SELECT p.id FROM public.profiles p
                         WHERE p.tenant_id = v_tenant AND p.team_id = v_team_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSE
        RETURN NEXT p_user_id;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_chat_unread(p_chat_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.chats
    SET unread_count = unread_count + 1,
        updated_at   = NOW()
    WHERE id = p_chat_id
      -- service role (webhooks) has no auth.uid(); signed-in users only touch their tenant
      AND (auth.uid() IS NULL OR tenant_id = public.current_tenant_id());
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Signup: never trust user-supplied metadata for tenant or role
-- ---------------------------------------------------------------------------
--  * Invited employee: the server creates the auth user with the service key
--    and sets app_metadata = { tenant_id, role, dynamic_role_id }.
--    app_metadata cannot be edited by the user.
--  * Self-serve signup: user_metadata.company_name present and no tenant in
--    app_metadata -> a new trial tenant is provisioned with this user as owner.
--  * Anything else is rejected, so no orphan or privileged profiles exist.
CREATE OR REPLACE FUNCTION public.provision_tenant(
    p_name        TEXT,
    p_owner_id    UUID,
    p_owner_name  TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    c_template CONSTANT UUID := '00000000-0000-0000-0000-000000000000';
    v_tenant   UUID;
    v_owner_role UUID;
BEGIN
    IF coalesce(trim(p_name), '') = '' THEN
        RAISE EXCEPTION 'tenant name is required';
    END IF;

    INSERT INTO public.tenants (name) VALUES (trim(p_name)) RETURNING id INTO v_tenant;

    -- Roles (keep a map old -> new to copy role_permissions)
    CREATE TEMP TABLE IF NOT EXISTS _role_map (old_id UUID, new_id UUID) ON COMMIT DROP;
    DELETE FROM _role_map;

    WITH src AS (
        SELECT id, name, scope_level, is_owner_role, gen_random_uuid() AS new_id
        FROM public.roles WHERE tenant_id = c_template
    ), ins AS (
        INSERT INTO public.roles (id, tenant_id, name, scope_level, is_owner_role)
        SELECT new_id, v_tenant, name, scope_level, is_owner_role FROM src
        RETURNING id
    )
    INSERT INTO _role_map SELECT id, new_id FROM src;

    INSERT INTO public.role_permissions (tenant_id, role_id, permission_id)
    SELECT v_tenant, m.new_id, rp.permission_id
    FROM public.role_permissions rp JOIN _role_map m ON m.old_id = rp.role_id;

    INSERT INTO public.system_fields (
        tenant_id, module, field_name, field_label, field_type, options,
        is_required, section_name, display_order, is_active)
    SELECT v_tenant, module, field_name, field_label, field_type, options,
           is_required, section_name, display_order, is_active
    FROM public.system_fields WHERE tenant_id = c_template;

    INSERT INTO public.system_settings (tenant_id, key, value)
    SELECT v_tenant, key, value FROM public.system_settings WHERE tenant_id = c_template;

    -- Top of the tenant's org chart
    INSERT INTO public.companies (tenant_id, name) VALUES (v_tenant, trim(p_name));

    SELECT new_id INTO v_owner_role
    FROM _role_map m JOIN public.roles r ON r.id = m.new_id
    WHERE r.is_owner_role
    LIMIT 1;

    IF p_owner_id IS NOT NULL THEN
        INSERT INTO public.profiles (id, tenant_id, full_name, role, dynamic_role_id)
        VALUES (p_owner_id, v_tenant, coalesce(p_owner_name, ''), 'ADMIN', v_owner_role)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    RETURN v_tenant;
END;
$$;
COMMENT ON FUNCTION public.provision_tenant(TEXT, UUID, TEXT) IS
    'Creates a tenant, clones template roles/fields/settings, and makes p_owner_id its admin.';

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant  UUID := nullif(NEW.raw_app_meta_data->>'tenant_id', '')::uuid;
    v_role    public.app_role := coalesce(
                  nullif(NEW.raw_app_meta_data->>'role', '')::public.app_role, 'SALES_REP');
    v_dyn     UUID := nullif(NEW.raw_app_meta_data->>'dynamic_role_id', '')::uuid;
    v_name    TEXT := coalesce(NEW.raw_user_meta_data->>'full_name', '');
    v_company TEXT := nullif(trim(coalesce(NEW.raw_user_meta_data->>'company_name', '')), '');
    v_seats   INT;
    v_used    INT;
BEGIN
    IF v_tenant IS NOT NULL THEN
        -- Invited into an existing tenant: enforce the seat limit.
        SELECT seat_limit INTO v_seats FROM public.tenants WHERE id = v_tenant AND NOT is_template;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'unknown tenant';
        END IF;
        SELECT count(*) INTO v_used FROM public.profiles
        WHERE tenant_id = v_tenant AND coalesce(is_active, TRUE);
        IF v_used >= v_seats THEN
            RAISE EXCEPTION 'seat limit reached (%)', v_seats USING ERRCODE = 'P0001';
        END IF;

        INSERT INTO public.profiles (id, tenant_id, full_name, role, dynamic_role_id)
        VALUES (NEW.id, v_tenant, v_name, v_role, v_dyn);

    ELSIF v_company IS NOT NULL THEN
        PERFORM public.provision_tenant(v_company, NEW.id, v_name);

    ELSE
        RAISE EXCEPTION 'signup requires an invitation or a company name';
    END IF;

    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Template defaults (base lead fields previously seeded by seed-base.mjs)
-- ---------------------------------------------------------------------------
INSERT INTO public.system_fields
    (tenant_id, module, field_name, field_label, field_type, options,
     is_required, section_name, display_order, is_active)
VALUES
    ('00000000-0000-0000-0000-000000000000', 'LEADS', 'lead_status', 'الحالة (أساسي)', 'PICKLIST',
     '["جديد","قيد التنفيذ","متابعة","مهتم","تم الإغلاق بنجاح","تم الإغلاق بخسارة","غير مهتم","مرفوض"]'::jsonb,
     FALSE, 'معلومات العميل (أساسي)', 1, TRUE),
    ('00000000-0000-0000-0000-000000000000', 'LEADS', 'lead_source', 'المصدر (أساسي)', 'PICKLIST',
     '["سوشيال ميديا","إحالة","الموقع الإلكتروني","مباشر","معرض","اتصال بارد","حملة بريد إلكتروني","أخرى"]'::jsonb,
     FALSE, 'معلومات العميل (أساسي)', 2, TRUE)
ON CONFLICT (tenant_id, module, field_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 10. Privileges
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.provision_tenant(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_tenant(TEXT, UUID, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.tenant_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_tenant_id() TO authenticated, service_role;
GRANT SELECT ON public.tenants TO authenticated;
