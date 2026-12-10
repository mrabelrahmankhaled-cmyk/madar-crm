-- Add is_active column to profiles to allow Admins to suspend users
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Update profiles RLS: Remove user's ability to update their own profile fully
-- Only ADMINs should be able to update profiles (roles, active status, etc)
DROP POLICY IF EXISTS "profiles: owner update own" ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin update all" ON public.profiles;

CREATE POLICY "profiles: admin update all"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (public.current_user_role() = 'ADMIN')
    WITH CHECK (public.current_user_role() = 'ADMIN');

-- Ensure SELECT remains open for all authenticated users to see teammates
DROP POLICY IF EXISTS "profiles: authenticated read all" ON public.profiles;

CREATE POLICY "profiles: authenticated read all"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (true);
