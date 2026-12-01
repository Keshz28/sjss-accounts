import { BookOpenCheck, ShieldCheck } from 'lucide-react';
/** Shared two-panel layout for sign-in, sign-up, confirmation and password screens. */
export function AuthShell({
  eyebrow,
  title,
  subtitle,
  error,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  error?: string;
  children: React.ReactNode;
}) {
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
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <p className="muted">{subtitle}</p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {children}
          <p className="small muted">
            Bookkeeping support, not a substitute for an accountant or an official payroll/tax
            filing system.
          </p>
        </div>
      </section>
    </main>
  );
}
