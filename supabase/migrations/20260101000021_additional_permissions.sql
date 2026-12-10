-- =============================================================================
--  Migration : 0019_additional_permissions.sql
--  Date      : 2026-07-30
--  Description: Adds missing permissions for Dashboards, Financials, and Campaigns.
-- =============================================================================

INSERT INTO public.permissions (name, description) VALUES
('view_reports', 'Can view dashboards and company-wide reports'),
('view_financials', 'Can view sensitive financial data and billing'),
('send_bulk_messages', 'Can send bulk WhatsApp or SMS messages'),
('manage_campaigns', 'Can create and manage marketing campaigns')
ON CONFLICT (name) DO NOTHING;

-- Grant these permissions to the CEO by default
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p 
WHERE r.name = 'CEO'
AND p.name IN ('view_reports', 'view_financials', 'send_bulk_messages', 'manage_campaigns')
ON CONFLICT DO NOTHING;
