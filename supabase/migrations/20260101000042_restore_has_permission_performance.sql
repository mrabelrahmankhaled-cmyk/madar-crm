-- Migration: 0039_restore_has_permission_performance.sql
-- Purpose: Remove `SET search_path = public` from has_permission() because it
--          forces Postgres to treat the function as an opaque black box,
--          preventing function inlining. This caused the RLS policy on `leads`
--          to evaluate the function per-row (24,000+ times), causing massive
--          CPU spikes and statement timeouts.
--          All table names inside are already fully schema-qualified (public.*)
--          and auth.uid() is schema-qualified, so search_path hijacking is
--          already mitigated.

CREATE OR REPLACE FUNCTION public.has_permission(req_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.permissions p
    WHERE p.name = req_permission
    AND (
      -- Explicitly granted to user
      EXISTS (
        SELECT 1 FROM public.user_permissions up
        WHERE up.user_id = auth.uid() AND up.permission_id = p.id AND up.is_granted = TRUE
      )
      OR
      -- Granted by role AND not explicitly revoked by user
      (
        EXISTS (
          SELECT 1 FROM public.role_permissions rp
          JOIN public.profiles pr ON pr.dynamic_role_id = rp.role_id
          WHERE pr.id = auth.uid() AND rp.permission_id = p.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.user_permissions up
          WHERE up.user_id = auth.uid() AND up.permission_id = p.id AND up.is_granted = FALSE
        )
      )
    )
  );
$$;
