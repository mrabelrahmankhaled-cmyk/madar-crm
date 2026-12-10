-- =================================================================================
-- 0005_add_soft_delete_to_leads.sql
-- Add deleted_at column to implement Soft Delete and update RLS policies
-- =================================================================================

-- 1. Add deleted_at column
ALTER TABLE leads ADD COLUMN deleted_at TIMESTAMPTZ DEFAULT NULL;

-- 2. Drop existing policies to avoid conflicts
DROP POLICY IF EXISTS "leads_select_policy" ON leads;
DROP POLICY IF EXISTS "leads_insert_policy" ON leads;
DROP POLICY IF EXISTS "leads_update_policy" ON leads;
DROP POLICY IF EXISTS "leads_delete_policy" ON leads;

-- =================================================================================
-- SELECT POLICY (View Leads) - Filters out deleted_at IS NOT NULL for EVERYONE
-- =================================================================================
CREATE POLICY "leads_select_policy" ON leads
FOR SELECT
TO authenticated
USING (
    deleted_at IS NULL
    AND (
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
    )
);

-- =================================================================================
-- INSERT POLICY (Create Leads)
-- =================================================================================
CREATE POLICY "leads_insert_policy" ON leads
FOR INSERT
TO authenticated
WITH CHECK (
    deleted_at IS NULL
    AND (
      -- ADMIN: Can insert for anyone
      public.get_user_role() = 'ADMIN'
      OR
      -- Everyone else: Can only insert leads assigned to themselves
      owner_id = auth.uid()
    )
);

-- =================================================================================
-- UPDATE POLICY (Modify Leads)
-- =================================================================================
CREATE POLICY "leads_update_policy" ON leads
FOR UPDATE
TO authenticated
USING (
    deleted_at IS NULL
    AND (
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
    )
);

-- =================================================================================
-- DELETE POLICY (Delete Leads)
-- =================================================================================
CREATE POLICY "leads_delete_policy" ON leads
FOR DELETE
TO authenticated
USING (
    -- Only ADMIN can perform a true SQL DELETE (Permanent Delete)
    public.get_user_role() = 'ADMIN'
);
