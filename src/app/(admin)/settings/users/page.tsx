import { redirect } from 'next/navigation'

export const metadata = {
  title: 'إدارة المستخدمين',
}

export default function UsersPage() {
  // Redirect legacy users page to the new RBAC team management page
  redirect('/settings/team')
}
