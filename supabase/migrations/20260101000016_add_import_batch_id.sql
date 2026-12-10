-- 0014_add_import_batch_id.sql
-- Description: Add import_batch_id to leads for rollback tracking

ALTER TABLE public.leads
ADD COLUMN import_batch_id UUID;

CREATE INDEX idx_leads_import_batch_id ON public.leads (import_batch_id);
