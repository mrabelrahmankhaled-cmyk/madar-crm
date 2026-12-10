-- Migration: 0037_performance_rpcs.sql
-- Purpose: Add helper RPCs to replace N+1 queries and sequential has_permission calls
-- Impact:  Reduces /leads page from ~10 sequential DB round-trips to 1-2

-- ---------------------------------------------------------------------------
-- 1. get_lead_status_counts()
--
--    Returns a single row per distinct lead_status with its count.
--    Replaces the N separate COUNT(*) queries (one per status tab) that were
--    fired sequentially on every /leads page load.
--
--    Security: SECURITY INVOKER -- respects the calling user RLS policies,
--    so each user only sees counts for leads they are allowed to read.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_lead_status_counts()
RETURNS TABLE(lead_status TEXT, count BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    l.lead_status,
    COUNT(*) AS count
  FROM public.leads l
  WHERE l.deleted_at IS NULL
  GROUP BY l.lead_status;
$$;

GRANT EXECUTE ON FUNCTION public.get_lead_status_counts() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. get_my_permissions(req_permissions TEXT[])
--
--    Accepts an array of permission names and returns a row for each one
--    with a boolean indicating whether the current user holds that permission.
--    Replaces 6 separate has_permission() RPC calls on /leads and /leads/[id].
--
--    Security: SECURITY DEFINER (same as has_permission) -- reads from
--    permissions, role_permissions, and user_permissions with elevated rights,
--    but only ever checks for auth.uid().
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_permissions(req_permissions TEXT[])
RETURNS TABLE(permission TEXT, allowed BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public          -- prevents search_path hijacking on SECURITY DEFINER functions
AS $$
  SELECT
    p.name AS permission,
    (
      EXISTS (
        SELECT 1 FROM public.user_permissions up
        WHERE up.user_id = auth.uid()
          AND up.permission_id = p.id
          AND up.is_granted = TRUE
      )
      OR (
        EXISTS (
          SELECT 1 FROM public.role_permissions rp
          JOIN public.profiles pr ON pr.dynamic_role_id = rp.role_id
          WHERE pr.id = auth.uid()
            AND rp.permission_id = p.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.user_permissions up
          WHERE up.user_id = auth.uid()
            AND up.permission_id = p.id
            AND up.is_granted = FALSE
        )
      )
    ) AS allowed
  FROM public.permissions p
  WHERE p.name = ANY(req_permissions);
$$;

GRANT EXECUTE ON FUNCTION public.get_my_permissions(TEXT[]) TO authenticated;
