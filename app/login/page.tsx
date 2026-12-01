import { AuthForm } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { configured } from '@/lib/server/db';
import { redirect } from 'next/navigation';
// Always render per request: the database check must use runtime settings, not build-time ones.
export const dynamic = 'force-dynamic';
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!configured()) redirect('/setup');
  const { error } = await searchParams;
  return (
    <AuthShell
      eyebrow="WELCOME BACK"
      title="Let’s get to your books."
      subtitle="Sign in to your business workspace."
      error={error}
    >
      <AuthForm />
    </AuthShell>
  );
}
