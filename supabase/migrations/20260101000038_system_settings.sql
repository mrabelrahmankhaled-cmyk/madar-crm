-- =============================================================================
--  Migration : 0035_system_settings.sql
--  Description: Create a system settings table for global toggles (e.g., hide_rejected_leads).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.system_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key VARCHAR(255) UNIQUE NOT NULL,
    value JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW())
);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- Allow read access for all authenticated users
CREATE POLICY "Enable read access for all authenticated users" ON public.system_settings
    FOR SELECT TO authenticated USING (true);

-- Allow updates for users with manage_roles permission or ADMIN role
CREATE POLICY "Enable update for admins" ON public.system_settings
    FOR UPDATE TO authenticated USING (
        public.current_user_role() = 'ADMIN' OR public.has_permission('manage_roles')
    );

-- Insert default value for hide_rejected_leads
INSERT INTO public.system_settings (key, value) VALUES ('hide_rejected_leads', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
