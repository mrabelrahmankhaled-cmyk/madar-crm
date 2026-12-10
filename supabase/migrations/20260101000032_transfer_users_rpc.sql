-- =================================================================================
-- 0030_transfer_users_rpc.sql
-- Creates get_transfer_users_in_my_scope to decouple User Visibility from Lead Visibility
-- specifically for the Transfer Leads Modal.
-- =================================================================================

CREATE OR REPLACE FUNCTION public.get_transfer_users_in_my_scope(p_user_id UUID)
RETURNS SETOF UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER
AS $$
DECLARE
    v_team_id UUID;
    v_branch_id UUID;
    v_country_id UUID;
    v_scope_level TEXT;
    v_legacy_role TEXT;
    v_can_transfer BOOLEAN;
BEGIN
    SELECT p.team_id, r.scope_level, p.role INTO v_team_id, v_scope_level, v_legacy_role 
    FROM public.profiles p 
    LEFT JOIN public.roles r ON p.dynamic_role_id = r.id
    WHERE p.id = p_user_id;

    v_can_transfer := public.has_permission('transfer_leads');

    -- 1. Global access
    IF v_scope_level = 'ALL' OR public.has_permission('scope_all') OR v_legacy_role IN ('ADMIN', 'CEO') THEN
        RETURN QUERY SELECT id FROM public.profiles;
    
    -- 2. Country scope
    ELSIF v_scope_level = 'COUNTRY' OR public.has_permission('scope_country') THEN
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

    -- 3. Branch scope (OR if they have transfer_leads permission, grant them branch visibility for transfers)
    ELSIF v_scope_level = 'BRANCH' OR public.has_permission('scope_branch') OR (v_can_transfer AND v_team_id IS NOT NULL) THEN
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

    -- 4. Team scope
    ELSIF v_scope_level = 'TEAM' OR public.has_permission('scope_team') THEN
        IF v_team_id IS NOT NULL THEN
            RETURN QUERY SELECT p.id FROM public.profiles p WHERE p.team_id = v_team_id;
        ELSE
            RETURN NEXT p_user_id;
        END IF;
        
    -- 5. Fallback to own scope
    ELSE
        RETURN NEXT p_user_id;
    END IF;
END;
$$;
