-- =================================================================================
-- 0027_translate_permission_descriptions.sql
-- Translates remaining English permission descriptions to Arabic for better UI/UX
-- =================================================================================

UPDATE public.permissions SET description = 'حذف العملاء نهائياً من النظام' WHERE name = 'delete_clients';
UPDATE public.permissions SET description = 'تصدير بيانات العملاء إلى ملف إكسيل' WHERE name = 'export_excel';
UPDATE public.permissions SET description = 'إدارة وإنشاء الحملات الإعلانية' WHERE name = 'manage_campaigns';
UPDATE public.permissions SET description = 'إدارة وإعداد هيكل الشركة والفروع والفرق' WHERE name = 'manage_hierarchy';
UPDATE public.permissions SET description = 'إنشاء الأدوار وتعديل مصفوفة الصلاحيات' WHERE name = 'manage_roles';
UPDATE public.permissions SET description = 'إنشاء وتعديل وإيقاف حسابات المستخدمين' WHERE name = 'manage_users';
UPDATE public.permissions SET description = 'إرسال رسائل جماعية (واتساب أو SMS)' WHERE name = 'send_bulk_messages';
UPDATE public.permissions SET description = 'تجاوز النطاق ورؤية جميع العملاء' WHERE name = 'view_all_clients';
UPDATE public.permissions SET description = 'الاطلاع على سجل نشاطات وعمليات النظام' WHERE name = 'view_audit_logs';
UPDATE public.permissions SET description = 'الاطلاع على البيانات المالية الحساسة' WHERE name = 'view_financials';
UPDATE public.permissions SET description = 'الاطلاع على التقارير والإحصائيات الشاملة' WHERE name = 'view_reports';
UPDATE public.permissions SET description = 'استيراد العملاء عبر ملفات إكسيل' WHERE name = 'import_excel';
UPDATE public.permissions SET description = 'حذف الملاحظات الخاصة بالعملاء' WHERE name = 'delete_notes';
