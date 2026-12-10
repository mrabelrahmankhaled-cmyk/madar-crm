-- =================================================================================
-- 0026_fallback_scope.sql
-- Fixes get_users_in_my_scope to allow CEO/ADMIN legacy roles to see all users
-- just in case dynamic_role_id is not set.
-- =================================================================================

CREATE OR REPLACE FUNCTION public.get_users_in_my_scope(p_user_id UUID)
RETURNS SETOF UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
    v_team_id UUID;
    v_branch_id UUID;
    v_country_id UUID;
    v_scope_level TEXT;
    v_legacy_role TEXT;
BEGIN
    -- 1. Get the user's team_id, scope_level, and legacy role
    SELECT p.team_id, r.scope_level, p.role INTO v_team_id, v_scope_level, v_legacy_role 
    FROM public.profiles p 
    LEFT JOIN public.roles r ON p.dynamic_role_id = r.id
    WHERE p.id = p_user_id;

    -- 2. Check scope level and fallback for legacy CEO/ADMIN
    IF v_scope_level = 'ALL' OR public.has_permission('scope_all') OR v_legacy_role IN ('ADMIN', 'CEO') THEN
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
