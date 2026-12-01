import { redirect } from 'next/navigation';
import { ResetPasswordForm } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { configured } from '@/lib/server/db';
// Always render per request: the database check must use runtime settings, not build-time ones.
export const dynamic = 'force-dynamic';
export default async function ResetPassword({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  if (!configured()) redirect('/setup');
  const { token } = await searchParams;
  if (!token) redirect('/forgot-password');
  return (
    <AuthShell
      eyebrow="RESET YOUR PASSWORD"
      title="Choose a new password."
      subtitle="Use at least 12 characters. Saving it signs you out on every other device."
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
