-- =================================================================================
-- 0024_fix_scope_level_and_leads_rls.sql
-- Fixes get_users_in_my_scope to respect the scope_level column from roles
-- Drops all lingering legacy RLS policies on leads that bypassed dynamic scope
-- =================================================================================

-- 1. Drop ALL legacy leads policies to ensure strict dynamic role enforcement
DROP POLICY IF EXISTS "leads: admin select all" ON public.leads;
DROP POLICY IF EXISTS "leads: data_manager select own only" ON public.leads;
DROP POLICY IF EXISTS "leads: supervisor select own and reps" ON public.leads;
DROP POLICY IF EXISTS "leads: rep select own only" ON public.leads;
DROP POLICY IF EXISTS "leads: admin insert" ON public.leads;
DROP POLICY IF EXISTS "leads: data_manager insert" ON public.leads;
DROP POLICY IF EXISTS "leads: supervisor insert" ON public.leads;
DROP POLICY IF EXISTS "leads: rep insert own" ON public.leads;
DROP POLICY IF EXISTS "leads: admin update all" ON public.leads;
DROP POLICY IF EXISTS "leads: data_manager update own" ON public.leads;
DROP POLICY IF EXISTS "leads: supervisor update own and reps" ON public.leads;
DROP POLICY IF EXISTS "leads: rep update own only" ON public.leads;
DROP POLICY IF EXISTS "leads: admin delete all" ON public.leads;
DROP POLICY IF EXISTS "leads: data_manager delete own" ON public.leads;
DROP POLICY IF EXISTS "leads_select_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_insert_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_update_policy" ON public.leads;
DROP POLICY IF EXISTS "leads_delete_policy" ON public.leads;

-- 2. Update get_users_in_my_scope to prioritize roles.scope_level
CREATE OR REPLACE FUNCTION public.get_users_in_my_scope(p_user_id UUID)
RETURNS SETOF UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
    v_team_id UUID;
    v_branch_id UUID;
    v_country_id UUID;
    v_scope_level TEXT;
BEGIN
    -- 1. Get the user's team_id and scope_level
    SELECT p.team_id, r.scope_level INTO v_team_id, v_scope_level 
    FROM public.profiles p 
    LEFT JOIN public.roles r ON p.dynamic_role_id = r.id
    WHERE p.id = p_user_id;

    -- 2. Check scope level
    IF v_scope_level = 'ALL' OR public.has_permission('scope_all') THEN
        -- Global access: return all profiles
        RETURN QUERY SELECT id FROM public.profiles;
    
    ELSIF v_scope_level = 'COUNTRY' OR public.has_permission('scope_country') THEN
        -- Access to all users in the same country
        IF v_team_id IS NOT NULL THEN
            SELECT b.country_id INTO v_country_id
            FROM public.teams t JOIN public.branches b ON b.id = t.branch_id
            WHERE t.id = v_team_id;

            RETURN QUERY 
            SELECT p.id 
            FROM public.profiles p JOIN public.teams t ON t.id = p.team_id
            JOIN public.branches b ON b.id = t.branch_id
            WHERE b.country_id = v_country_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'BRANCH' OR public.has_permission('scope_branch') THEN
        -- Access to all users in the same branch
        IF v_team_id IS NOT NULL THEN
            SELECT t.branch_id INTO v_branch_id
            FROM public.teams t WHERE t.id = v_team_id;

            RETURN QUERY 
            SELECT p.id 
            FROM public.profiles p JOIN public.teams t ON t.id = p.team_id
            WHERE t.branch_id = v_branch_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;

    ELSIF v_scope_level = 'TEAM' OR public.has_permission('scope_team') THEN
        -- Access to all users in the exact same team
        IF v_team_id IS NOT NULL THEN
            RETURN QUERY SELECT p.id FROM public.profiles p WHERE p.team_id = v_team_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;
        
    ELSE
        -- Restricted access: only themselves (OWN scope)
        RETURN NEXT p_user_id;
    END IF;
END;
$$;

-- 3. Replace leads dynamic select to strictly use get_users_in_my_scope 
-- (and has_permission('view_all_clients') as fallback for safety)
DROP POLICY IF EXISTS "leads_dynamic_select" ON public.leads;
CREATE POLICY "leads_dynamic_select" ON public.leads
FOR SELECT TO authenticated
USING (
    public.has_permission('view_all_clients') 
    OR 
    owner_id IN (SELECT public.get_users_in_my_scope(auth.uid()))
);
