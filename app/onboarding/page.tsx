import { context } from '@/lib/server/data';
import { OrganizationForm } from '@/components/organization-form';
export const dynamic = 'force-dynamic';
export default async function Onboarding() {
  await context();
  return (
    <main className="onboarding">
      <span className="eyebrow">LET’S MAKE THIS YOURS</span>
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
