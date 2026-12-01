import { AuthForm } from '@/components/auth-form';
import { configured } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { BookOpenCheck, ShieldCheck } from 'lucide-react';
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (!configured()) redirect('/setup');
  const { error } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-intro">
        <div className="brand">
          <BookOpenCheck /> SJSS <span>ACCOUNTS</span>
        </div>
        <div>
          <span className="eyebrow light">A LITTLE CLARITY, EVERY DAY</span>
          <h1>
            Good books.
            <br />
            Clearer decisions.
          </h1>
          <p>
            A simple place for your daily purchases, staff payments, and the bigger financial
            picture.
          </p>
        </div>
        <p>
          <ShieldCheck size={18} /> Your business. Your records. Privately kept.
        </p>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Let’s get to your books.</h2>
          <p className="muted">Sign in to your business workspace.</p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <AuthForm />
          <p className="small muted">
            Bookkeeping support, not a substitute for an accountant or an official payroll/tax
            filing system.
          </p>
        </div>
      </section>
    </main>
  );
}
