import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FolderKanban, Plus } from 'lucide-react';
import { snapshot } from '@/lib/server/data';
import { CommandForm } from '@/components/command-form';
import { totals } from '@/lib/domain/reports';
import { money } from '@/lib/domain/money';
import { projectRange } from '@/lib/server/project-range';
import { quotationSummary } from '@/lib/domain/projects';
export default async function Projects({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const q = await searchParams;
  let range;
  try {
    range = projectRange(q, s);
  } catch (e) {
    return (
      <section className="card">
        <h1>Check the date range</h1>
        <p>{e instanceof Error ? e.message : 'Invalid dates'}</p>
        <Link href="/projects" className="button">
          Reset dates
        </Link>
      </section>
    );
  }
  const quotationFileCount = (quotations: { id: string }[]) =>
    s.quotation_files.filter((f) => quotations.some((q) => q.id === f.quotation_id)).length;
  const fmt = (value: bigint) => money(value, s.org.currency, s.org.precision);
  const projects = s.projects.filter((project) => (q.status ? project.status === q.status : true));
  const cards = [
    ...projects.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description,
      status: project.status,
    })),
    {
      id: 'general',
      name: 'General / business-wide',
      description: 'Business costs and receipts that have not been assigned to a project.',
      status: 'general',
    },
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">EVERY PROJECT, CLEARLY ACCOUNTED FOR</span>
          <h1>Projects</h1>
          <p>Create projects as work comes in, and track each one’s income and expenses.</p>
        </div>
        <a className="button" href="#create-project">
          <Plus size={17} /> Create project
        </a>
      </div>
      <section className="card">
        <form className="project-filters">
          <label>
            From
            <input name="from" type="date" defaultValue={range.from} required />
          </label>
          <label>
            To
            <input name="to" type="date" defaultValue={range.to} required />
          </label>
          <label>
            Project status
            <select name="status" defaultValue={q.status ?? ''}>
              <option value="">All projects</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <button className="secondary">Update overview</button>
        </form>
        <p className="small muted">
          Posted entries only · {s.org.currency} · {s.org.basis} basis · {range.from} to {range.to}
        </p>
      </section>
      <div className="project-grid project-list">
        {cards.map((project) => {
          const t = totals(s, { ...range, project: project.id });
          const quote = project.id === 'general' ? null : quotationSummary(s, project.id);
          const params = new URLSearchParams({
            project: project.id,
            from: range.from,
            to: range.to,
          });
          return (
            <article className="card project-card" key={project.id}>
              <div className="card-heading">
                <FolderKanban size={24} />
                <span className="badge">{project.status}</span>
              </div>
              <h2>{project.name}</h2>
              <p>{project.description || 'No description added.'}</p>
              <dl>
                <dt>Income</dt>
                <dd>{fmt(t.income)}</dd>
                <dt>Expenses</dt>
                <dd>{fmt(t.expenses)}</dd>
                <dt>Net result</dt>
                <dd>{fmt(t.net)}</dd>
                {quote && quote.quotations.length > 0 && (
                  <>
                    <dt>Total quoted</dt>
                    <dd>{fmt(quote.quoted)}</dd>
                    <dt className="balance-due">
                      {quote.balance < 0n ? 'Overpaid by' : 'Balance to collect'}
                    </dt>
                    <dd className="balance-due">
                      {fmt(quote.balance < 0n ? -quote.balance : quote.balance)}
                    </dd>
                  </>
                )}
              </dl>
              <div className="project-tools">
                {project.id !== 'general' && (
                  <Link
                    className="button secondary small-button"
                    href={`/projects/${project.id}?from=${range.from}&to=${range.to}`}
                  >
                    Open project
                  </Link>
                )}
                {quote && quotationFileCount(quote.quotations) > 0 && (
                  <Link className="text-link" href={`/projects/${project.id}#quotations`}>
                    Quotation files ({quotationFileCount(quote.quotations)})
                  </Link>
                )}
                <Link className="text-link" href={`/transactions?${params}`}>
                  Transactions
                </Link>
                <Link className="text-link" href={`/reports?${params}`}>
                  Reports & exports
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      <section className="card project-list" id="create-project">
        <h2>Create a project</h2>
        <p className="muted">
          Only a name is required. You can have several active projects at once.
        </p>
        <CommandForm
          action="project"
          label="Create project"
          quotationFile="Quotation PDF (optional)"
          fields={[
            { name: 'name', label: 'Project name', required: true, maxLength: 160 },
            {
              name: 'quoted_amount',
              label: 'Quoted price (optional)',
              inputMode: 'decimal',
              hint: `${s.org.currency}. You can add quotations for extra work later on the project page.`,
            },
            { name: 'quote_date', label: 'Quotation date (optional)', type: 'date' },
            {
              name: 'description',
              label: 'Project description',
              type: 'textarea',
              maxLength: 1000,
              hint: 'Optional location, work type, or other useful details.',
            },
          ]}
        />
      </section>
    </>
  );
}
