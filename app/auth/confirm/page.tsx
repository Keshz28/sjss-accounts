import { redirect } from 'next/navigation';
import { ConfirmEmailForm } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { configured } from '@/lib/server/db';
// Always render per request: the database check must use runtime settings, not build-time ones.
export const dynamic = 'force-dynamic';
// Opening the emailed link only shows this page; confirming needs a click. Email scanners
// that pre-open links therefore cannot use up the single-use token.
export default async function ConfirmEmail({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  if (!configured()) redirect('/setup');
  const { token } = await searchParams;
  if (!token) redirect('/login');
  return (
    <AuthShell
      eyebrow="ONE LAST STEP"
      title="Confirm your email."
      subtitle="Confirm this address to finish setting up your sign-in."
    >
      <ConfirmEmailForm token={token} />
    </AuthShell>
  );
}
