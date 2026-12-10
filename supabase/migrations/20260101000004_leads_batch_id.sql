-- =================================================================================
-- 0004_leads_batch_id.sql
-- Add batch_id to track bulk imports for the Undo feature
-- =================================================================================

ALTER TABLE leads
ADD COLUMN IF NOT EXISTS batch_id uuid;

-- Create an index to make bulk deletes fast
CREATE INDEX IF NOT EXISTS idx_leads_batch_id ON leads(batch_id);
