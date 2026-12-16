-- =============================================================================
--  W3: unified WhatsApp inbox
--
--  1. Permissions view_whatsapp_chats / reply_whatsapp_chats, granted to every
--     role that works with leads (scope above OWN, or edit_clients /
--     manage_whatsapp). Role editors can change this per role afterwards.
--  2. chats / messages RLS follows the lead hierarchy:
--       * WhatsApp admins (legacy ADMIN or manage_whatsapp): every chat;
--       * view_whatsapp_chats + company-wide (view_all_clients / scope_all):
--         every chat, including unlinked ones;
--       * view_whatsapp_chats otherwise: chats whose lead owner or assigned
--         agent is in get_users_in_my_scope() (a team leader sees their team);
--       * an explicit user_access grant on the number (unchanged).
--     Messages are visible when their chat is. Browsers can no longer write
--     chats or messages at all: sending, assignment, read state and linking
--     go through the server, which checks view / reply permissions.
--  3. chats.assigned_to / assigned_at ("تولّي المحادثة").
--  4. Outbound helpers (service role only):
--       wa_queue_outbound: stores the message as "pending" BEFORE Meta is called;
--       wa_mark_sent:      stores Meta's wamid, then applies any status that
--                          arrived before it (wa_status_buffer).
--     wa_apply_status now buffers statuses of a wamid not stored yet.
--  5. chats / messages are added to the realtime publication.
--
--  Safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Permissions
-- ---------------------------------------------------------------------------
INSERT INTO public.permissions (name, description)
SELECT v.name, v.description
FROM (VALUES
  ('view_whatsapp_chats',  'مشاهدة محادثات واتساب ضمن نطاق المستخدم'),
  ('reply_whatsapp_chats', 'الرد على محادثات واتساب وإرسال الرسائل والقوالب')
) AS v(name, description)
WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.name = v.name);

INSERT INTO public.role_permissions (tenant_id, role_id, permission_id)
SELECT r.tenant_id, r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE p.name IN ('view_whatsapp_chats', 'reply_whatsapp_chats')
  AND (
    coalesce(r.scope_level, 'OWN') <> 'OWN'
    OR EXISTS (
      SELECT 1 FROM public.role_permissions rp JOIN public.permissions pp ON pp.id = rp.permission_id
      WHERE rp.role_id = r.id AND pp.name IN ('edit_clients', 'manage_whatsapp')
    )
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Assignment
-- ---------------------------------------------------------------------------
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_chats_assigned_to ON public.chats (assigned_to) WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chats_tenant_last_message ON public.chats (tenant_id, last_message_at DESC);

-- ---------------------------------------------------------------------------
-- 3. RLS: chats / messages
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "chats: monitor select own accounts"  ON public.chats;
DROP POLICY IF EXISTS "chats: monitor update own accounts"  ON public.chats;
DROP POLICY IF EXISTS "chats: super admin select all"       ON public.chats;
DROP POLICY IF EXISTS "chats: super admin insert"           ON public.chats;
DROP POLICY IF EXISTS "chats: super admin update"           ON public.chats;
DROP POLICY IF EXISTS "chats: super admin delete"           ON public.chats;
DROP POLICY IF EXISTS chats_select_scoped                   ON public.chats;

CREATE POLICY chats_select_scoped ON public.chats
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_wa_super_admin())
    OR (
      (SELECT public.has_permission('view_whatsapp_chats'))
      AND (
        (SELECT public.has_permission('view_all_clients'))
        OR (SELECT public.has_permission('scope_all'))
        OR assigned_to = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
        OR EXISTS (
          SELECT 1 FROM public.leads l
          WHERE l.id = chats.lead_id
            AND l.owner_id = ANY (ARRAY(SELECT public.get_users_in_my_scope((SELECT auth.uid()))))
        )
      )
    )
    OR phone_account_id IN (
      SELECT ua.phone_account_id FROM public.user_access ua
      WHERE ua.user_id = (SELECT auth.uid()) AND (ua.expires_at IS NULL OR ua.expires_at > now())
    )
  );

DROP POLICY IF EXISTS "messages: monitor insert own accounts" ON public.messages;
DROP POLICY IF EXISTS "messages: monitor select own accounts" ON public.messages;
DROP POLICY IF EXISTS "messages: super admin select all"      ON public.messages;
DROP POLICY IF EXISTS "messages: super admin insert"          ON public.messages;
DROP POLICY IF EXISTS "messages: super admin update"          ON public.messages;
DROP POLICY IF EXISTS "messages: super admin delete"          ON public.messages;
DROP POLICY IF EXISTS messages_select_scoped                  ON public.messages;

-- Visible when the chat is (the chats policy above applies inside EXISTS).
CREATE POLICY messages_select_scoped ON public.messages
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_wa_super_admin())
    OR EXISTS (SELECT 1 FROM public.chats c WHERE c.id = messages.chat_id)
  );

-- Writes only through the server (service role).
REVOKE INSERT, UPDATE, DELETE ON public.chats    FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.messages FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Outbound helpers + early status buffer
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wa_status_buffer (
  wa_message_id TEXT        PRIMARY KEY,
  tenant_id     UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  status        TEXT        NOT NULL CHECK (status IN ('sent', 'delivered', 'read', 'failed')),
  status_at     TIMESTAMPTZ,
  error         JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wa_status_buffer_created ON public.wa_status_buffer (created_at);
ALTER TABLE public.wa_status_buffer ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wa_status_buffer FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.wa_status_buffer TO service_role;
COMMENT ON TABLE public.wa_status_buffer IS
  'Delivery statuses that arrived before the sent message stored its wamid; applied by wa_mark_sent. Service role only.';

-- Same rules as 20260112000001, plus: a status for a wamid we have not stored
-- yet (Meta answered the webhook before our send request returned) is kept.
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
    DELETE FROM public.wa_status_buffer WHERE created_at < now() - interval '2 days';
  END IF;
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.wa_queue_outbound(
  p_tenant        UUID,
  p_chat          UUID,
  p_user          UUID,
  p_content_type  TEXT,
  p_text          TEXT,
  p_caption       TEXT,
  p_media_url     TEXT,
  p_media_mime    TEXT,
  p_media_size    BIGINT,
  p_template_name TEXT,
  p_metadata      JSONB,
  p_preview       TEXT
)
RETURNS UUID
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_msg UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.chats c WHERE c.id = p_chat AND c.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'chat % is not in workspace %', p_chat, p_tenant;
  END IF;
  IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user AND p.tenant_id = p_tenant) THEN
    RAISE EXCEPTION 'user is not in workspace %', p_tenant;
  END IF;

  INSERT INTO public.messages (
    tenant_id, chat_id, sender_type, sent_by_user_id, content_type, text_body, media_caption,
    media_url, media_mime_type, media_size_bytes, template_name, metadata, delivery_status, delivery_status_at, sent_at
  ) VALUES (
    p_tenant, p_chat, 'agent', p_user, p_content_type::public.msg_content_type, p_text, p_caption,
    p_media_url, p_media_mime, p_media_size, p_template_name, coalesce(p_metadata, '{}'::jsonb), 'pending', now(), now()
  )
  RETURNING id INTO v_msg;

  UPDATE public.chats SET
    last_message_at      = now(),
    last_message_preview = left(p_preview, 200),
    is_archived          = FALSE
  WHERE id = p_chat;
  RETURN v_msg;
END;
$$;

-- Meta accepted the message: store its wamid, mark it sent, apply early statuses.
CREATE OR REPLACE FUNCTION public.wa_mark_sent(p_tenant UUID, p_message UUID, p_wamid TEXT)
RETURNS TEXT
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_buf RECORD;
  v_status TEXT;
BEGIN
  UPDATE public.messages SET
    wa_message_id      = p_wamid,
    delivery_status    = 'sent',
    delivery_status_at = now()
  WHERE id = p_message AND tenant_id = p_tenant AND sender_type = 'agent'
    AND delivery_status = 'pending' AND wa_message_id IS NULL;

  SELECT * INTO v_buf FROM public.wa_status_buffer WHERE wa_message_id = p_wamid AND tenant_id = p_tenant;
  IF FOUND THEN
    PERFORM public.wa_apply_status(p_tenant, p_wamid, v_buf.status, v_buf.status_at, v_buf.error);
    DELETE FROM public.wa_status_buffer WHERE wa_message_id = p_wamid;
  END IF;

  SELECT delivery_status::text INTO v_status FROM public.messages WHERE id = p_message AND tenant_id = p_tenant;
  RETURN v_status;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.wa_apply_status(uuid, text, text, timestamptz, jsonb)',
    'public.wa_queue_outbound(uuid, uuid, uuid, text, text, text, text, text, bigint, text, jsonb, text)',
    'public.wa_mark_sent(uuid, uuid, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Realtime (RLS above decides who receives which rows)
-- ---------------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['chats', 'messages'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
