-- Add is_read column to leads table
ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false;

-- Add an index for faster filtering of unread leads
CREATE INDEX IF NOT EXISTS idx_leads_is_read ON leads(is_read) WHERE is_read = false;
