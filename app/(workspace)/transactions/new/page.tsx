import { transactionFormData } from '@/components/form-data';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { snapshot } from '@/lib/server/data';
import { TransactionForm } from '@/components/transaction-form';
export default async function NewTransaction({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const s = await snapshot();
  const requestedProject = (await searchParams).project;
  if (
    requestedProject &&
    requestedProject !== 'general' &&
    !s.projects.some((project) => project.id === requestedProject && project.status === 'active')
  )
    return (
      <section className="card">
        <h1>Project unavailable for new entries</h1>
        <p>
          This project is archived or is not available in this business. Reopen it before adding
          transactions.
        </p>
        <Link href="/projects" className="button">
          View projects
        </Link>
      </section>
    );
  const preference = (await cookies()).get(`sjss-payment-${s.org.id}`)?.value;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">THE EVERYDAY DETAILS</span>
          <h1>Add a transaction</h1>
          <p>Keep your books up to date, one entry at a time.</p>
        </div>
      </div>
      <TransactionForm
        s={transactionFormData(s)}
        paymentPreference={s.accounts.find((a) => a.id === preference && a.is_cash)?.id}
        projectPreference={
          s.projects.find(
            (project) => project.id === requestedProject && project.status === 'active',
          )?.id
        }
      />
    </>
  );
}
