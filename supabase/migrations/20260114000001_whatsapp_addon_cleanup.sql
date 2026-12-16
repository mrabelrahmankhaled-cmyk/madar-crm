-- =============================================================================
--  W4: WhatsApp paid add-on, status-buffer pruning, legacy cleanup
--
--  1. tenants.whatsapp_addon_enabled (default false) / max_whatsapp_numbers
--     (default 1, >= 0). Workspaces that ALREADY have a connected number are
--     switched on (limit = their current count, at least 1) so nothing live stops.
--     Workspaces cannot change these columns (tenants has no update policy).
--  2. admin_set_whatsapp_addon(): platform admin only; logged in
--     platform_audit_log AND in the workspace's sys_audit_logs.
--     admin_list_tenants() also returns the add-on state.
--  3. A trigger on phone_accounts enforces the add-on and the number limit in
--     the database (the workspace row is locked, so two simultaneous "add
--     number" requests cannot both pass the limit).
--  4. my_whatsapp_addon(): add-on state of the signed-in user's workspace.
--  5. wa_status_buffer: unmatched statuses are pruned after 24 hours
--     (wa_apply_status and wa_prune_status_buffer(), called by the daily cron).
--  6. Legacy tables wa_accounts / wa_conversations / wa_messages, their enum
--     types and increment_chat_unread() are dropped. The migration STOPS if any
--     of those tables still holds rows (export them first).
--
--  Safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add-on columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS whatsapp_addon_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS max_whatsapp_numbers   INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenants_max_whatsapp_numbers_check') THEN
    ALTER TABLE public.tenants ADD CONSTRAINT tenants_max_whatsapp_numbers_check
      CHECK (max_whatsapp_numbers >= 0 AND max_whatsapp_numbers <= 100);
  END IF;
END $$;

COMMENT ON COLUMN public.tenants.whatsapp_addon_enabled IS 'Paid WhatsApp Cloud API add-on (set by the platform admin).';
COMMENT ON COLUMN public.tenants.max_whatsapp_numbers   IS 'How many WhatsApp numbers the workspace may connect.';

-- Keep workspaces that already use WhatsApp working.
UPDATE public.tenants t
SET whatsapp_addon_enabled = TRUE,
    max_whatsapp_numbers   = greatest(t.max_whatsapp_numbers, c.n)
FROM (
  SELECT tenant_id, count(*)::int AS n FROM public.phone_accounts
  WHERE NOT is_deleted GROUP BY tenant_id
) c
WHERE c.tenant_id = t.id AND NOT t.whatsapp_addon_enabled;

-- ---------------------------------------------------------------------------
-- 2. Platform admin control
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_whatsapp_addon(p_tenant_id UUID, p_enabled BOOLEAN, p_max_numbers INTEGER)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_old  RECORD;
  v_name TEXT;
BEGIN
  PERFORM public._assert_platform_admin();
  IF p_enabled IS NULL OR p_max_numbers IS NULL OR p_max_numbers < 0 OR p_max_numbers > 100 THEN
    RAISE EXCEPTION 'max numbers must be 0..100';
  END IF;
  SELECT whatsapp_addon_enabled, max_whatsapp_numbers INTO v_old
  FROM public.tenants WHERE id = p_tenant_id AND NOT is_template FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown tenant'; END IF;

  UPDATE public.tenants SET whatsapp_addon_enabled = p_enabled, max_whatsapp_numbers = p_max_numbers
  WHERE id = p_tenant_id;

  PERFORM public._platform_log(p_tenant_id, 'set_whatsapp_addon', jsonb_build_object(
    'from', jsonb_build_object('enabled', v_old.whatsapp_addon_enabled, 'max_numbers', v_old.max_whatsapp_numbers),
    'to',   jsonb_build_object('enabled', p_enabled, 'max_numbers', p_max_numbers)));

  -- Also in the workspace's own audit trail.
  SELECT full_name INTO v_name FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.sys_audit_logs (tenant_id, table_name, record_id, action, old_data, new_data, user_id, user_name)
  VALUES (
    p_tenant_id, 'tenants', p_tenant_id, 'UPDATE',
    jsonb_build_object('tenant_id', p_tenant_id, 'whatsapp_addon_enabled', v_old.whatsapp_addon_enabled, 'max_whatsapp_numbers', v_old.max_whatsapp_numbers),
    jsonb_build_object('tenant_id', p_tenant_id, 'whatsapp_addon_enabled', p_enabled, 'max_whatsapp_numbers', p_max_numbers),
    auth.uid(),
    'مدير المنصة' || coalesce(' (' || v_name || ')', '')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_whatsapp_addon(UUID, BOOLEAN, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_whatsapp_addon(UUID, BOOLEAN, INTEGER) TO authenticated;

-- Same as 20260103000003 plus the WhatsApp add-on columns (return type changes).
DROP FUNCTION IF EXISTS public.admin_list_tenants();
CREATE FUNCTION public.admin_list_tenants()
RETURNS TABLE (
  id UUID, name TEXT, status TEXT, plan TEXT, billing_cycle TEXT,
  trial_ends_at TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
  seats_used INTEGER, seat_limit INTEGER, seat_limit_override INTEGER,
  leads_count BIGINT, contact_name TEXT, contact_email TEXT, contact_phone TEXT,
  pending_payments INTEGER, created_at TIMESTAMPTZ,
  whatsapp_addon_enabled BOOLEAN, max_whatsapp_numbers INTEGER, whatsapp_numbers_used INTEGER
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public._assert_platform_admin();
  RETURN QUERY
  SELECT t.id, t.name, t.status, t.plan, t.billing_cycle, t.trial_ends_at, t.current_period_end,
         (SELECT count(*)::int FROM public.profiles p WHERE p.tenant_id = t.id AND coalesce(p.is_active, TRUE)),
         t.seat_limit, t.seat_limit_override,
         (SELECT count(*) FROM public.leads l WHERE l.tenant_id = t.id AND l.deleted_at IS NULL),
         t.contact_name, t.contact_email, t.contact_phone,
         (SELECT count(*)::int FROM public.payment_records r WHERE r.tenant_id = t.id AND r.status = 'pending'),
         t.created_at,
         t.whatsapp_addon_enabled, t.max_whatsapp_numbers,
         (SELECT count(*)::int FROM public.phone_accounts pa WHERE pa.tenant_id = t.id AND NOT pa.is_deleted)
  FROM public.tenants t
  WHERE NOT t.is_template
  ORDER BY t.created_at DESC;
END $$;
REVOKE ALL ON FUNCTION public.admin_list_tenants() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_tenants() TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Database-enforced add-on + number limit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_enforce_number_limit()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_enabled BOOLEAN;
  v_max     INTEGER;
  v_used    INTEGER;
BEGIN
  -- Only when a number becomes active in the workspace (new, or restored).
  IF NEW.is_deleted OR (TG_OP = 'UPDATE' AND NOT OLD.is_deleted) THEN
    RETURN NEW;
  END IF;
  -- Row lock: concurrent additions for the same workspace wait here.
  SELECT whatsapp_addon_enabled, max_whatsapp_numbers INTO v_enabled, v_max
  FROM public.tenants WHERE id = NEW.tenant_id FOR UPDATE;
  IF NOT coalesce(v_enabled, FALSE) THEN
    RAISE EXCEPTION 'WA_ADDON_DISABLED: WhatsApp add-on is not enabled for this workspace' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_used FROM public.phone_accounts
  WHERE tenant_id = NEW.tenant_id AND NOT is_deleted AND id <> NEW.id;
  IF v_used >= v_max THEN
    RAISE EXCEPTION 'WA_NUMBER_LIMIT: workspace may connect % WhatsApp number(s)', v_max USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.wa_enforce_number_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_wa_number_limit ON public.phone_accounts;
CREATE TRIGGER zz_wa_number_limit
  BEFORE INSERT OR UPDATE OF is_deleted ON public.phone_accounts
  FOR EACH ROW EXECUTE FUNCTION public.wa_enforce_number_limit();

-- ---------------------------------------------------------------------------
-- 4. Add-on state for the signed-in workspace (billing / settings)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_whatsapp_addon()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'enabled', t.whatsapp_addon_enabled,
    'max_numbers', t.max_whatsapp_numbers,
    'used_numbers', (SELECT count(*) FROM public.phone_accounts pa WHERE pa.tenant_id = t.id AND NOT pa.is_deleted))
  FROM public.tenants t WHERE t.id = public.current_tenant_id();
$$;
REVOKE ALL ON FUNCTION public.my_whatsapp_addon() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_whatsapp_addon() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Status buffer pruning (24 hours)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_prune_status_buffer()
RETURNS INTEGER
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_n INTEGER;
BEGIN
  DELETE FROM public.wa_status_buffer WHERE created_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;

-- Same as 20260113000001 except the opportunistic pruning window (24 hours).
CREATE OR REPLACE FUNCTION public.wa_apply_status(
  p_tenant UUID, p_wamid TEXT, p_status TEXT, p_at TIMESTAMPTZ, p_error JSONB DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_rows INT;
  v_rank TEXT[] := ARRAY['pending','sent','delivered','read'];
BEGIN
  IF p_status NOT IN ('sent', 'delivered', 'read', 'failed') THEN RETURN FALSE; END IF;

  UPDATE public.messages m SET
    delivery_status    = p_status::public.msg_delivery_status,
    delivery_status_at = coalesce(p_at, now()),
    error_details      = CASE WHEN p_status = 'failed' THEN p_error ELSE m.error_details END
  WHERE m.tenant_id = p_tenant
    AND m.wa_message_id = p_wamid
    AND m.sender_type <> 'customer'
    AND (
      CASE
        WHEN p_status = 'failed' THEN coalesce(m.delivery_status::text, 'pending') IN ('pending', 'sent')
        WHEN coalesce(m.delivery_status::text, 'pending') = 'failed' THEN p_status IN ('delivered', 'read')
        ELSE array_position(v_rank, p_status) > array_position(v_rank, coalesce(m.delivery_status::text, 'pending'))
      END
    );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows > 0 THEN RETURN TRUE; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.wa_message_id = p_wamid) THEN
    INSERT INTO public.wa_status_buffer AS b (wa_message_id, tenant_id, status, status_at, error)
    VALUES (p_wamid, p_tenant, p_status, p_at, p_error)
    ON CONFLICT (wa_message_id) DO UPDATE SET
      status    = EXCLUDED.status,
      status_at = EXCLUDED.status_at,
      error     = EXCLUDED.error
    WHERE b.tenant_id = EXCLUDED.tenant_id
      AND CASE
            WHEN EXCLUDED.status = 'failed' THEN b.status = 'sent'
            WHEN b.status = 'failed' THEN EXCLUDED.status IN ('delivered', 'read')
            ELSE array_position(v_rank, EXCLUDED.status) > array_position(v_rank, b.status)
          END;
    DELETE FROM public.wa_status_buffer WHERE created_at < now() - interval '24 hours';
  END IF;
  RETURN FALSE;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.wa_prune_status_buffer()', 'public.wa_apply_status(uuid, text, text, timestamptz, jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Legacy QR / single-app tables (only when empty)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  n BIGINT;
BEGIN
  FOREACH t IN ARRAY ARRAY['wa_messages', 'wa_conversations', 'wa_accounts'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION 'Legacy table public.% still has % row(s). Export or delete them, then push this migration again.', t, n;
      END IF;
    END IF;
  END LOOP;
END $$;

DROP TABLE IF EXISTS public.wa_messages;
DROP TABLE IF EXISTS public.wa_conversations;
DROP TABLE IF EXISTS public.wa_accounts;
DROP TYPE IF EXISTS public.wa_message_direction;
DROP TYPE IF EXISTS public.wa_message_type;
DROP TYPE IF EXISTS public.wa_message_status;
DROP FUNCTION IF EXISTS public.increment_chat_unread(UUID);
