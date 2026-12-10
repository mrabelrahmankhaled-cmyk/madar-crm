-- Migration: 0042_default_lead_status.sql
-- Purpose: Set default value for lead_status to 'عميل جديد', cleanup null statuses, and harden RPC

-- 1. Alter table to have 'عميل جديد' as default for lead_status
ALTER TABLE public.leads 
  ALTER COLUMN lead_status SET DEFAULT 'عميل جديد';

-- 2. Update any existing rows that have NULL or empty lead_status
UPDATE public.leads
SET lead_status = 'عميل جديد'
WHERE lead_status IS NULL 
   OR TRIM(lead_status) = '' 
   OR lead_status = 'null';

-- 3. Update get_lead_status_counts() to coalesce any unexpected nulls to 'عميل جديد'
CREATE OR REPLACE FUNCTION public.get_lead_status_counts()
RETURNS TABLE(lead_status TEXT, count BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    COALESCE(NULLIF(TRIM(l.lead_status), ''), 'عميل جديد') AS lead_status,
    COUNT(*) AS count
  FROM public.leads l
  WHERE l.deleted_at IS NULL
  GROUP BY COALESCE(NULLIF(TRIM(l.lead_status), ''), 'عميل جديد');
$$;

GRANT EXECUTE ON FUNCTION public.get_lead_status_counts() TO authenticated;