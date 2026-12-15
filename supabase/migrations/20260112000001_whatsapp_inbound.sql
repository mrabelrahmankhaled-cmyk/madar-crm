-- =============================================================================
--  W2: inbound WhatsApp Cloud API webhooks (/api/webhook/whatsapp/<account id>)
--
--  * chats.last_inbound_at: last customer message (24-hour reply window, W3).
--  * messages.delivery_status_at: time of the current delivery status.
--  * phone_accounts.default_owner_id: owner of leads auto-created from this
--    number (auto_create_lead = true).
--  * wa_match_lead(): the non-deleted lead of a WhatsApp sender in one
--    workspace (exact international number, +/00 forms, or a unique local
--    number with a leading 0 / without the country code).
--  * wa_ingest_inbound_message(): one inbound message in ONE transaction:
--    idempotent on the Meta message id (wamid), find/create the chat, link or
--    create the lead, store the message, bump unread / last message / window.
--  * wa_apply_status(): sent / delivered / read / failed for an outbound
--    message; a status never moves backwards (a late "delivered" never
--    overwrites "read").
--  All three functions: service role only.
--
--  Safe to re-run.
-- =============================================================================

ALTER TABLE public.chats    ADD COLUMN IF NOT EXISTS last_inbound_at    TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS delivery_status_at TIMESTAMPTZ;
ALTER TABLE public.phone_accounts
  ADD COLUMN IF NOT EXISTS default_owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.chats.last_inbound_at IS
  'Time of the last message FROM the customer. Free-form replies are allowed for 24 hours after it.';
COMMENT ON COLUMN public.phone_accounts.default_owner_id IS
  'Owner of leads created automatically from this number (auto_create_lead).';

-- Idempotency key (exists since 20260101000035; kept explicit for the checks).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_wa_message_id_key') THEN
    ALTER TABLE public.messages ADD CONSTRAINT messages_wa_message_id_key UNIQUE (wa_message_id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Lead of a WhatsApp sender (NULL when none or ambiguous)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_match_lead(p_tenant UUID, p_from TEXT)
RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_digits TEXT := regexp_replace(coalesce(p_from, ''), '\D', '', 'g');
  v_lead   UUID;
  v_cands  TEXT[] := ARRAY[]::TEXT[];
  v_ids    UUID[];
  k        INT;
BEGIN
  IF v_digits LIKE '00%' THEN v_digits := substr(v_digits, 3); END IF;
  IF length(v_digits) < 8 THEN RETURN NULL; END IF;

  -- 1. Same international number (how leads are normalized: digits only).
  SELECT l.id INTO v_lead FROM public.leads l
  WHERE l.tenant_id = p_tenant AND l.deleted_at IS NULL
    AND l.unified_phone IN (v_digits, '+' || v_digits, '00' || v_digits)
  ORDER BY (l.unified_phone = v_digits) DESC, l.created_at
  LIMIT 1;
  IF v_lead IS NOT NULL THEN RETURN v_lead; END IF;

  -- 2. Lead saved as a local number (0 + national number, or without the
  --    country code). Only used when exactly one lead matches.
  FOR k IN 8 .. length(v_digits) - 1 LOOP
    v_cands := v_cands || right(v_digits, k) || ('0' || right(v_digits, k));
  END LOOP;
  SELECT array_agg(l.id) INTO v_ids FROM (
    SELECT l.id FROM public.leads l
    WHERE l.tenant_id = p_tenant AND l.deleted_at IS NULL AND l.unified_phone = ANY (v_cands)
    LIMIT 2
  ) l;
  IF coalesce(array_length(v_ids, 1), 0) = 1 THEN RETURN v_ids[1]; END IF;
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- One inbound message (idempotent on wamid)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_ingest_inbound_message(
  p_tenant         UUID,
  p_account        UUID,
  p_wamid          TEXT,
  p_from           TEXT,
  p_contact_name   TEXT,
  p_sent_at        TIMESTAMPTZ,
  p_content_type   TEXT,
  p_text           TEXT,
  p_caption        TEXT,
  p_media_mime     TEXT,
  p_metadata       JSONB,
  p_preview        TEXT,
  p_reply_to_wamid TEXT DEFAULT NULL
)
RETURNS TABLE (message_id UUID, chat_id UUID, inserted BOOLEAN, lead_id UUID, lead_created BOOLEAN, media_url TEXT)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_acc      RECORD;
  v_digits   TEXT := regexp_replace(coalesce(p_from, ''), '\D', '', 'g');
  v_name     TEXT := nullif(left(btrim(coalesce(p_contact_name, '')), 120), '');
  v_at       TIMESTAMPTZ := coalesce(p_sent_at, now());
  v_existing RECORD;
  v_lead     UUID;
  v_created  BOOLEAN := FALSE;
  v_owner    UUID;
  v_chat     UUID;
  v_chatlead UUID;
  v_reply    UUID;
  v_msg      UUID;
BEGIN
  IF p_wamid IS NULL OR p_wamid = '' THEN RAISE EXCEPTION 'wamid is required'; END IF;
  IF v_digits LIKE '00%' THEN v_digits := substr(v_digits, 3); END IF;
  IF v_digits = '' THEN RAISE EXCEPTION 'sender phone is required'; END IF;

  SELECT pa.id, pa.auto_create_lead, pa.default_owner_id INTO v_acc
  FROM public.phone_accounts pa
  WHERE pa.id = p_account AND pa.tenant_id = p_tenant AND NOT pa.is_deleted;
  IF NOT FOUND THEN RAISE EXCEPTION 'WhatsApp number % is not in workspace %', p_account, p_tenant; END IF;

  -- Meta may deliver the same webhook twice at the same time: one at a time per wamid.
  PERFORM pg_advisory_xact_lock(hashtextextended('wa:' || p_wamid, 0));

  SELECT m.id, m.chat_id, m.media_url, m.tenant_id INTO v_existing
  FROM public.messages m WHERE m.wa_message_id = p_wamid;
  IF FOUND THEN
    IF v_existing.tenant_id <> p_tenant THEN RAISE EXCEPTION 'wamid belongs to another workspace'; END IF;
    RETURN QUERY
      SELECT v_existing.id, v_existing.chat_id, FALSE, c.lead_id, FALSE, v_existing.media_url
      FROM public.chats c WHERE c.id = v_existing.chat_id;
    RETURN;
  END IF;

  -- Lead: existing chat link, else match by phone, else create (if enabled).
  SELECT c.lead_id INTO v_chatlead FROM public.chats c
  WHERE c.phone_account_id = p_account AND c.customer_phone = v_digits;
  IF v_chatlead IS NOT NULL AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = v_chatlead AND l.deleted_at IS NULL) THEN
    v_lead := v_chatlead;
  ELSE
    v_lead := public.wa_match_lead(p_tenant, v_digits);
  END IF;

  IF v_lead IS NULL AND v_acc.auto_create_lead THEN
    SELECT p.id INTO v_owner FROM public.profiles p
    WHERE p.tenant_id = p_tenant AND p.is_active AND p.id IN (
      v_acc.default_owner_id,
      (SELECT c.updated_by FROM public.phone_account_credentials c WHERE c.phone_account_id = p_account))
    ORDER BY (p.id = v_acc.default_owner_id) DESC NULLS LAST
    LIMIT 1;
    IF v_owner IS NULL THEN
      SELECT p.id INTO v_owner FROM public.profiles p
      WHERE p.tenant_id = p_tenant AND p.is_active
      ORDER BY (p.role = 'ADMIN') DESC, p.created_at
      LIMIT 1;
    END IF;
    IF v_owner IS NOT NULL THEN
      INSERT INTO public.leads (tenant_id, owner_id, lead_name, unified_phone, lead_source)
      VALUES (p_tenant, v_owner, coalesce(v_name, '+' || v_digits), v_digits, 'WhatsApp')
      ON CONFLICT (tenant_id, unified_phone) DO NOTHING
      RETURNING id INTO v_lead;
      v_created := v_lead IS NOT NULL;
      -- Same number saved meanwhile (or in the recycle bin): link only a live lead.
      IF v_lead IS NULL THEN
        SELECT l.id INTO v_lead FROM public.leads l
        WHERE l.tenant_id = p_tenant AND l.unified_phone = v_digits AND l.deleted_at IS NULL;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.chats AS c (
    tenant_id, phone_account_id, customer_phone, wa_id, contact_name, lead_id,
    last_message_at, last_message_preview, unread_count, last_inbound_at
  ) VALUES (
    p_tenant, p_account, v_digits, v_digits, v_name, v_lead,
    v_at, left(p_preview, 200), 1, v_at
  )
  ON CONFLICT (phone_account_id, customer_phone) DO UPDATE SET
    contact_name         = coalesce(EXCLUDED.contact_name, c.contact_name),
    wa_id                = coalesce(c.wa_id, EXCLUDED.wa_id),
    lead_id              = coalesce(EXCLUDED.lead_id, c.lead_id),
    last_message_preview = CASE WHEN EXCLUDED.last_message_at >= coalesce(c.last_message_at, '-infinity'::timestamptz)
                                THEN EXCLUDED.last_message_preview ELSE c.last_message_preview END,
    last_message_at      = greatest(coalesce(c.last_message_at, '-infinity'::timestamptz), EXCLUDED.last_message_at),
    last_inbound_at      = greatest(coalesce(c.last_inbound_at, '-infinity'::timestamptz), EXCLUDED.last_inbound_at),
    unread_count         = c.unread_count + 1,
    is_archived          = FALSE
  RETURNING c.id, c.lead_id INTO v_chat, v_lead;

  IF p_reply_to_wamid IS NOT NULL THEN
    SELECT m.id INTO v_reply FROM public.messages m
    WHERE m.wa_message_id = p_reply_to_wamid AND m.tenant_id = p_tenant;
  END IF;

  INSERT INTO public.messages (
    tenant_id, chat_id, sender_type, content_type, text_body, media_caption, media_mime_type,
    metadata, wa_message_id, reply_to_message_id, sent_at
  ) VALUES (
    p_tenant, v_chat, 'customer', p_content_type::public.msg_content_type, p_text, p_caption, p_media_mime,
    coalesce(p_metadata, '{}'::jsonb), p_wamid, v_reply, v_at
  )
  RETURNING id INTO v_msg;

  RETURN QUERY SELECT v_msg, v_chat, TRUE, v_lead, v_created, NULL::TEXT;
END;
$$;

-- ---------------------------------------------------------------------------
-- Delivery status of an outbound message (never moves backwards)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wa_apply_status(
  p_tenant UUID, p_wamid TEXT, p_status TEXT, p_at TIMESTAMPTZ, p_error JSONB DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_rows INT;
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
        -- failed only replaces a message not yet delivered
        WHEN p_status = 'failed' THEN coalesce(m.delivery_status::text, 'pending') IN ('pending', 'sent')
        -- delivered / read prove success, even after a failed event
        WHEN coalesce(m.delivery_status::text, 'pending') = 'failed' THEN p_status IN ('delivered', 'read')
        ELSE array_position(ARRAY['pending','sent','delivered','read'], p_status)
           > array_position(ARRAY['pending','sent','delivered','read'], coalesce(m.delivery_status::text, 'pending'))
      END
    );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.wa_match_lead(uuid, text)',
    'public.wa_ingest_inbound_message(uuid, uuid, text, text, text, timestamptz, text, text, text, text, jsonb, text, text)',
    'public.wa_apply_status(uuid, text, text, timestamptz, jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
