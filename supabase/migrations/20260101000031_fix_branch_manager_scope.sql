-- =============================================================================
--  Migration : 0029_fix_branch_manager_scope.sql
--  Description: Fixes the scope_level for the "مدير الفرع" role.
--               In a previous migration, the name was updated but the scope 
--               remained "OWN". This sets it to "BRANCH".
-- =============================================================================

UPDATE public.roles 
SET scope_level = 'BRANCH' 
WHERE name = 'مدير الفرع';

UPDATE public.roles 
SET scope_level = 'COUNTRY' 
WHERE name = 'مدير عام البلد';

UPDATE public.roles 
SET scope_level = 'OWN' 
WHERE name = 'مسؤولة الموارد البشرية';

UPDATE public.roles 
SET scope_level = 'TEAM' 
WHERE name = 'قائد فريق';

UPDATE public.roles 
SET scope_level = 'OWN' 
WHERE name = 'موظفة مبيعات';

UPDATE public.roles 
SET scope_level = 'ALL' 
WHERE name IN ('الرئيس التنفيذي', 'نائبة الرئيس التنفيذي');
