-- =============================================================================
--  W1: WhatsApp Cloud API numbers, self-serve (each workspace brings its own
--  Meta app credentials).
--
--  * phone_accounts gets the Meta fields shown in the settings screen
--    (WABA ID, verified name, quality rating, webhook state, last error) and
--    auto_create_lead (default off; used by the webhook in W2).
--  * phone_number becomes optional: it is filled from Meta
--    (display_phone_number) when the number is tested and activated.
--  * phone_account_credentials holds the access token, app secret and webhook
--    verify token, ENCRYPTED by the app (AES-256-GCM, key in WA_CREDENTIALS_KEY).
--    Nobody but the service role can read or write it: RLS on with no
--    permissive policy, and every privilege revoked from anon / authenticated.
--  * The (phone_account_id, tenant_id) foreign key keeps credentials in the
--    same workspace as their number.
--
--  Safe to re-run. Existing rows are not changed.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. phone_accounts: Meta fields
-- ---------------------------------------------------------------------------
ALTER TABLE public.phone_accounts ALTER COLUMN phone_number DROP NOT NULL;

ALTER TABLE public.phone_accounts
  ADD COLUMN IF NOT EXISTS waba_id             TEXT,
  ADD COLUMN IF NOT EXISTS verified_name       TEXT,
  ADD COLUMN IF NOT EXISTS quality_rating      TEXT,
  ADD COLUMN IF NOT EXISTS auto_create_lead    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS webhook_subscribed  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS webhook_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_verified_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error          TEXT;

COMMENT ON COLUMN public.phone_accounts.auto_create_lead IS
  'When true, a message from an unknown number creates a lead (Click-to-WhatsApp ads). Default: an unlinked chat.';
COMMENT ON COLUMN public.phone_accounts.webhook_subscribed IS
  'The Meta app is subscribed to this WABA (POST /<WABA_ID>/subscribed_apps succeeded).';
COMMENT ON COLUMN public.phone_accounts.webhook_verified_at IS
  'Last time Meta verified /api/webhook/whatsapp/<id> with this number''s verify token.';

-- Target of the credentials foreign key below.
CREATE UNIQUE INDEX IF NOT EXISTS uq_phone_accounts_id_tenant ON public.phone_accounts (id, tenant_id);

-- ---------------------------------------------------------------------------
-- 2. Encrypted credentials (service role only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.phone_account_credentials (
  phone_account_id  UUID        PRIMARY KEY,
  tenant_id         UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  access_token_enc  TEXT,                 -- v1:<iv>:<tag>:<ciphertext>, base64
  access_token_hint TEXT,                 -- e.g. EAA•••9x2a (shown in the UI)
  app_secret_enc    TEXT,
  app_secret_hint   TEXT,
  verify_token_enc  TEXT        NOT NULL,
  updated_by        UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT phone_account_credentials_account_fk
    FOREIGN KEY (phone_account_id, tenant_id)
    REFERENCES public.phone_accounts (id, tenant_id) ON DELETE CASCADE,
  CONSTRAINT phone_account_credentials_enc_format CHECK (
    verify_token_enc LIKE 'v1:%'
    AND (access_token_enc IS NULL OR access_token_enc LIKE 'v1:%')
    AND (app_secret_enc   IS NULL OR app_secret_enc   LIKE 'v1:%')
  )
);

COMMENT ON TABLE public.phone_account_credentials IS
  'Meta credentials per WhatsApp number, encrypted by the app (AES-256-GCM). Service role only: never readable from the browser.';

ALTER TABLE public.phone_account_credentials ENABLE ROW LEVEL SECURITY;

-- Same RESTRICTIVE workspace policy as every business table. There is
-- deliberately NO permissive policy: signed-in users can never read or write.
DROP POLICY IF EXISTS tenant_isolation ON public.phone_account_credentials;
CREATE POLICY tenant_isolation ON public.phone_account_credentials AS RESTRICTIVE
  USING (tenant_id = (SELECT public.current_tenant_id()))
  WITH CHECK (tenant_id = (SELECT public.current_tenant_id()));

REVOKE ALL ON public.phone_account_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.phone_account_credentials TO service_role;
