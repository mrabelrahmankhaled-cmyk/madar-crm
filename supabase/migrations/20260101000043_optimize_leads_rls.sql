-- Migration: 0040_optimize_leads_rls.sql
-- Purpose: Optimize the RLS policy on `leads` to ensure that the expensive
--          functions (`has_permission` and `get_users_in_my_scope`) are
--          evaluated EXACTLY ONCE per query, rather than per row. This prevents
--          Postgres from accidentally evaluating the scope for all 24,000+ leads.

-- 1. Drop existing policies
DROP POLICY IF EXISTS "leads_dynamic_select" ON public.leads;
DROP POLICY IF EXISTS "leads_dynamic_update" ON public.leads;
DROP POLICY IF EXISTS "leads_dynamic_delete" ON public.leads;

-- 2. Recreate Select Policy with array wrapping optimization
-- Wrapping the subquery in ARRAY() forces Postgres to evaluate it once
-- and then use a simple IN / ANY array check per row.
CREATE POLICY "leads_dynamic_select" ON public.leads
FOR SELECT TO authenticated
USING (
    (SELECT public.has_permission('view_all_clients'))
    OR 
    owner_id = ANY ( ARRAY( SELECT public.get_users_in_my_scope(auth.uid()) ) )
);

-- 3. Recreate Update Policy
CREATE POLICY "leads_dynamic_update" ON public.leads
FOR UPDATE TO authenticated
USING (
    (SELECT public.has_permission('scope_all'))
    OR 
    owner_id = ANY ( ARRAY( SELECT public.get_users_in_my_scope(auth.uid()) ) )
)
WITH CHECK (
    (SELECT public.has_permission('edit_clients'))
    AND 
    (
        (SELECT public.has_permission('scope_all'))
        OR 
        owner_id = ANY ( ARRAY( SELECT public.get_users_in_my_scope(auth.uid()) ) )
    )
);

-- 4. Recreate Delete Policy (No change needed since no OR clauses, but recreating for consistency)
CREATE POLICY "leads_dynamic_delete" ON public.leads
FOR DELETE TO authenticated
USING (
    (SELECT public.has_permission('delete_clients'))
);
