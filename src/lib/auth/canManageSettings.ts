/**
 * Workspace settings (custom fields, layouts, backup) are managed by the
 * workspace ADMIN — the same rule the database enforces on system_fields
 * (RLS policy "system_fields: admin full write").
 *
 * The 'manage_settings' permission is honoured too, so a role can be granted it
 * later, but it was never seeded: checking it alone locked every admin out.
 */
export async function canManageSettings(supabase: any): Promise<boolean> {
  const [{ data: role }, { data: perm }] = await Promise.all([
    supabase.rpc('current_user_role'),
    supabase.rpc('has_permission', { req_permission: 'manage_settings' }),
  ])
  return role === 'ADMIN' || perm === true
}
