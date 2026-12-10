-- Migration: 0038_harden_has_permission_search_path.sql
-- Purpose: Add SET search_path = public to the existing has_permission()
--          SECURITY DEFINER function to close the search_path hijacking
--          vulnerability identified during the 0037 performance review.
--
-- Note: CREATE OR REPLACE preserves all existing grants and references.

CREATE OR REPLACE FUNCTION public.has_permission(req_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public          -- prevents search_path hijacking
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
