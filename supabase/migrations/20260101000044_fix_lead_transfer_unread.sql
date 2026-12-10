-- Migration: 0041_fix_lead_transfer_unread.sql
-- Purpose: Automatically mark leads as unread when transferred to a new owner.
-- This ensures that regardless of how a lead is transferred (Bulk Transfer, Single Edit, etc),
-- the new owner sees it as unread in the CRM Leads page.

CREATE OR REPLACE FUNCTION public.handle_lead_owner_transfer()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Only act if the owner_id has actually changed and is not null
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id AND NEW.owner_id IS NOT NULL THEN
        -- Ensure the lead is marked as unread for the new owner
        NEW.is_read = false;
    END IF;
    
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.handle_lead_owner_transfer() IS
'Fired before a lead update. If the owner_id changes, it forces the lead to be unread.';

DROP TRIGGER IF EXISTS on_lead_owner_transfer ON public.leads;
CREATE TRIGGER on_lead_owner_transfer
    BEFORE UPDATE OF owner_id ON public.leads
    FOR EACH ROW
    EXECUTE PROCEDURE public.handle_lead_owner_transfer();
