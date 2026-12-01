'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="auth-card">
      <h1>We couldn’t load this page</h1>
      <p>Your saved records are safe. Check your connection and database setup, then try again.</p>
      <button onClick={reset}>Try again</button>
      <Link href="/">Back to dashboard</Link>
    </main>
  );
}
