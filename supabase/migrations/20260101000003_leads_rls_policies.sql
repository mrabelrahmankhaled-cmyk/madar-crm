-- =================================================================================
-- 0003_leads_rls_policies.sql
-- Enforce strict Data Access Rules (Row Level Security) on the "leads" table.
-- =================================================================================

-- 1. Enable RLS on leads table (if not already enabled)
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;

-- 2. Drop existing policies to avoid conflicts
-- Note: Replace these names if your old policies had different names, 
-- or simply drop them manually in the Supabase UI if needed.
DROP POLICY IF EXISTS "Enable read access for all users" ON leads;
DROP POLICY IF EXISTS "Enable insert for authenticated users only" ON leads;
DROP POLICY IF EXISTS "Enable update for users based on owner_id" ON leads;
DROP POLICY IF EXISTS "Enable delete for users based on owner_id" ON leads;
DROP POLICY IF EXISTS "Admin can access all leads" ON leads;
DROP POLICY IF EXISTS "Users can view their own leads" ON leads;
DROP POLICY IF EXISTS "Users can insert their own leads" ON leads;
DROP POLICY IF EXISTS "Users can update their own leads" ON leads;
DROP POLICY IF EXISTS "Users can delete their own leads" ON leads;
DROP POLICY IF EXISTS "leads_select_policy" ON leads;
DROP POLICY IF EXISTS "leads_insert_policy" ON leads;
DROP POLICY IF EXISTS "leads_update_policy" ON leads;
DROP POLICY IF EXISTS "leads_delete_policy" ON leads;

-- =================================================================================
-- Helper Function to get current user's role efficiently
-- =================================================================================
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT role::text FROM public.profiles WHERE id = auth.uid();
$$;

-- =================================================================================
-- SELECT POLICY (View Leads)
-- =================================================================================
CREATE POLICY "leads_select_policy" ON leads
FOR SELECT
TO authenticated
USING (
    -- ADMIN: Can see ALL leads
    public.get_user_role() = 'ADMIN'
    OR
    -- DATA_MANAGER & SALES_REP: Can see ONLY their own leads
    (
      public.get_user_role() IN ('DATA_MANAGER', 'SALES_REP') 
      AND 
      owner_id = auth.uid()
    )
    OR
    -- SALES_SUPERVISOR: Can see their own leads OR any lead owned by a SALES_REP
    (
      public.get_user_role() = 'SALES_SUPERVISOR'
      AND (
        owner_id = auth.uid()
        OR 
        owner_id IN (SELECT id FROM public.profiles WHERE role = 'SALES_REP')
      )
    )
);

-- =================================================================================
-- INSERT POLICY (Create Leads)
-- =================================================================================
CREATE POLICY "leads_insert_policy" ON leads
FOR INSERT
TO authenticated
WITH CHECK (
    -- ADMIN: Can insert for anyone
    public.get_user_role() = 'ADMIN'
    OR
    -- Everyone else: Can only insert leads assigned to themselves
    owner_id = auth.uid()
);

-- =================================================================================
-- UPDATE POLICY (Modify Leads)
-- =================================================================================
CREATE POLICY "leads_update_policy" ON leads
FOR UPDATE
TO authenticated
USING (
    -- ADMIN: Can modify ALL leads
    public.get_user_role() = 'ADMIN'
    OR
    -- DATA_MANAGER & SALES_REP: Can modify ONLY their own leads
    (
      public.get_user_role() IN ('DATA_MANAGER', 'SALES_REP') 
      AND 
      owner_id = auth.uid()
    )
    OR
    -- SALES_SUPERVISOR: Can modify their own leads OR any lead owned by a SALES_REP
    (
      public.get_user_role() = 'SALES_SUPERVISOR'
      AND (
        owner_id = auth.uid()
        OR 
        owner_id IN (SELECT id FROM public.profiles WHERE role = 'SALES_REP')
      )
    )
);

-- =================================================================================
-- DELETE POLICY (Delete Leads)
-- =================================================================================
CREATE POLICY "leads_delete_policy" ON leads
FOR DELETE
TO authenticated
USING (
    -- ADMIN: Can delete ALL leads
    public.get_user_role() = 'ADMIN'
    OR
    -- DATA_MANAGER & SALES_REP: Can delete ONLY their own leads
    (
      public.get_user_role() IN ('DATA_MANAGER', 'SALES_REP') 
      AND 
      owner_id = auth.uid()
    )
    OR
    -- SALES_SUPERVISOR: Can delete their own leads OR any lead owned by a SALES_REP
    (
      public.get_user_role() = 'SALES_SUPERVISOR'
      AND (
        owner_id = auth.uid()
        OR 
        owner_id IN (SELECT id FROM public.profiles WHERE role = 'SALES_REP')
      )
    )
);
