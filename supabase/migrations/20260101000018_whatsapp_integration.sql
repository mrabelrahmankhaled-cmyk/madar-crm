-- =============================================================================
--  CRM — WhatsApp Integration Schema
--  Migration : 0016_whatsapp_integration.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1.  ENUM Types
-- ---------------------------------------------------------------------------
CREATE TYPE public.wa_message_direction AS ENUM ('inbound', 'outbound');
CREATE TYPE public.wa_message_type AS ENUM ('text', 'image', 'document', 'template');
CREATE TYPE public.wa_message_status AS ENUM ('sent', 'delivered', 'read', 'failed');

-- ---------------------------------------------------------------------------
-- 2.  wa_accounts (To manage the 15 company numbers)
-- ---------------------------------------------------------------------------
CREATE TABLE public.wa_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number VARCHAR(50) UNIQUE NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    wa_account_id VARCHAR(100) NOT NULL,
    access_token TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.wa_accounts IS 'Manages WhatsApp Business numbers integrated with the CRM.';

CREATE TRIGGER wa_accounts_updated_at
BEFORE UPDATE ON public.wa_accounts
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3.  wa_conversations (Links specific CRM Lead to Company WA Number)
-- ---------------------------------------------------------------------------
CREATE TABLE public.wa_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    wa_account_id UUID NOT NULL REFERENCES public.wa_accounts(id) ON DELETE CASCADE,
    last_message_at TIMESTAMPTZ,
    unread_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT wa_conversations_lead_account_key UNIQUE (lead_id, wa_account_id)
);

COMMENT ON TABLE public.wa_conversations IS 'Tracks ongoing WhatsApp conversations between leads and specific company numbers.';

CREATE TRIGGER wa_conversations_updated_at
BEFORE UPDATE ON public.wa_conversations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4.  wa_messages (Stores chat history)
-- ---------------------------------------------------------------------------
CREATE TABLE public.wa_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.wa_conversations(id) ON DELETE CASCADE,
    meta_message_id VARCHAR(255) UNIQUE NOT NULL,
    direction public.wa_message_direction NOT NULL,
    message_type public.wa_message_type NOT NULL,
    content JSONB NOT NULL,
    status public.wa_message_status,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.wa_messages IS 'Stores individual WhatsApp messages belonging to a conversation.';

-- ---------------------------------------------------------------------------
-- 5.  Row Level Security (RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE public.wa_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_messages ENABLE ROW LEVEL SECURITY;

-- wa_accounts: everyone can read active accounts, admin can manage
CREATE POLICY "Enable read access for all authenticated users on wa_accounts"
    ON public.wa_accounts FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Enable all access for admins on wa_accounts"
    ON public.wa_accounts FOR ALL
    TO authenticated
    USING (public.current_user_role() = 'ADMIN');

-- wa_conversations: all authenticated users can access for now
CREATE POLICY "Enable all access for authenticated users on wa_conversations"
    ON public.wa_conversations FOR ALL
    TO authenticated
    USING (true);

-- wa_messages: all authenticated users can access for now
CREATE POLICY "Enable all access for authenticated users on wa_messages"
    ON public.wa_messages FOR ALL
    TO authenticated
    USING (true);
