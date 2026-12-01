import Link from 'next/link';
import { BookOpenCheck, Database, ShieldCheck, ArrowRight } from 'lucide-react';
export default function Setup() {
  return (
    <main className="setup-page">
      <div className="brand">
        <BookOpenCheck /> SJSS <span>ACCOUNTS</span>
      </div>
      <section className="setup-hero">
        <span className="eyebrow">YOUR BOOKS, IN GOOD ORDER</span>
        <h1>
          A clearer picture
          <br />
          of your business.
        </h1>
        <p>
          Daily expenses. Staff payments. Reliable monthly reports.
          <br />
          Connect your private database to get started.
        </p>
        <div className="setup-grid">
          <article className="card">
            <Database />
            <h2>Connect Supabase</h2>
            <p>
              Apply the migration in <code>supabase/migrations</code>, then add your project URL and
              publishable key to <code>.env.local</code>.
            </p>
            <pre>
              NEXT_PUBLIC_SUPABASE_URL=
              <br />
              NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
            </pre>
          </article>
          <article className="card">
            <ShieldCheck />
            <h2>Made for real records</h2>
            <p>
              Balanced journals, private receipts, tenant access controls, and a complete history of
              corrections.
            </p>
            <p className="notice">
              No database connected. No sample balances or financial data are shown.
            </p>
          </article>
        </div>
        <Link className="button" href="/login">
          Continue after setup <ArrowRight size={16} />
        </Link>
        <p className="small muted">
          Restart the development server after configuring environment variables. Full instructions
          are in README.md.
        </p>
      </section>
    </main>
  );
}
