-- =============================================================================
--  Migration : 20260106000001_base_lead_fields.sql
--  Base lead fields for every workspace.
--
--  The "add lead" / lead profile forms are built from system_fields. The
--  workspace template only had lead_status and lead_source, so workspaces
--  created by signup had no name / phone inputs (and lead creation failed
--  validation). The original single-company app seeded these with a script.
--
--  Adds, for the template AND every existing workspace that lacks them:
--    lead_name, unified_phone (required), owner_id (employee picker),
--    last_contact_date. Existing rows with the same name are left untouched.
-- =============================================================================

WITH base(field_name, field_label, field_type, is_required, display_order) AS (
    VALUES
        ('lead_name',         'اسم العميل (أساسي)',       'SINGLE_LINE'::public.custom_field_type, TRUE,  1),
        ('unified_phone',     'رقم الهاتف (أساسي)',       'PHONE'::public.custom_field_type,       TRUE,  2),
        ('owner_id',          'الموظف المسؤول (أساسي)',   'LOOKUP'::public.custom_field_type,      FALSE, 5),
        ('last_contact_date', 'تاريخ آخر تواصل (أساسي)', 'DATE'::public.custom_field_type,        FALSE, 6)
)
INSERT INTO public.system_fields
    (tenant_id, module, field_name, field_label, field_type, options,
     is_required, section_name, display_order, is_active)
SELECT t.id, 'LEADS', b.field_name, b.field_label, b.field_type, NULL,
       b.is_required, 'معلومات العميل (أساسي)', b.display_order, TRUE
FROM public.tenants t
CROSS JOIN base b
ON CONFLICT (tenant_id, module, field_name) DO NOTHING;

-- Put status / source after name & phone, only where they still have the
-- template defaults (a workspace that reordered its layout keeps its order).
UPDATE public.system_fields
SET display_order = CASE field_name WHEN 'lead_status' THEN 3 ELSE 4 END
WHERE module = 'LEADS'
  AND section_name = 'معلومات العميل (أساسي)'
  AND ((field_name = 'lead_status' AND display_order = 1)
    OR (field_name = 'lead_source' AND display_order = 2));
