import { context } from '@/lib/server/data';
import { OrganizationForm } from '@/components/organization-form';
import { signOut } from '@/lib/server/auth-actions';
export const dynamic = 'force-dynamic';
export default async function Onboarding() {
  const { user } = await context();
  return (
    <main className="onboarding">
      <section className="card stack join-card">
        <span className="eyebrow">JOINING SOMEONE ELSE’S BUSINESS?</span>
        <h2>Ask the owner to add you</h2>
        <p>
          Don’t set up a new business below. Send the owner your email address,{' '}
          <strong className="wrap">{user.email}</strong>. They add you in{' '}
          <strong>Settings &amp; audit</strong>. Then refresh this page.
        </p>
        <p className="small muted wrap">
          If they ask for your user ID, it is: <code>{user.id}</code>
        </p>
        <form action={signOut}>
          <button className="text-button">Sign out</button>
        </form>
      </section>
      <span className="eyebrow">STARTING YOUR OWN BUSINESS?</span>
      <h1>Your business, your books.</h1>
      <p className="muted">
        Review your settings. You can leave legal and tax details blank for now.
      </p>
      <section className="card">
        <OrganizationForm />
      </section>
    </main>
  );
}
