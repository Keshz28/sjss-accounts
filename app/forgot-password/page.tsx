import { redirect } from 'next/navigation';
import { ForgotPasswordForm } from '@/components/auth-form';
import { AuthShell } from '@/components/auth-shell';
import { configured } from '@/lib/server/db';
export const dynamic = 'force-dynamic';
export default function ForgotPassword() {
  if (!configured()) redirect('/setup');
  return (
    <AuthShell
      eyebrow="RESET YOUR PASSWORD"
      title="Forgot your password?"
      subtitle="Enter your sign-in email and we’ll send you a link to choose a new password."
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
