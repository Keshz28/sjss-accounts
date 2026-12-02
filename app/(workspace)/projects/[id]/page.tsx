import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { projectRange } from '@/lib/server/project-range';
import { totals, ledger } from '@/lib/domain/reports';
import { sum, money } from '@/lib/domain/money';
import { CommandForm } from '@/components/command-form';
export default async function ProjectDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const id = (await params).id;
  const selected = s.projects.find((item) => item.id === id);
  if (!selected) notFound();
  const q = await searchParams;
  let range;
  try {
    range = projectRange(q, s);
  } catch (e) {
    return (
      <section className="card">
        <h1>Check the date range</h1>
        <p>{e instanceof Error ? e.message : 'Invalid dates'}</p>
        <Link href={`/projects/${id}`} className="button">
          Reset dates
        </Link>
      </section>
    );
  }
  const f = { ...range, project: id };
  const t = totals(s, f);
  const fmt = (value: bigint | string) => money(value, s.org.currency, s.org.precision);
  const cash = ledger(s).filter(
    (row) =>
      row.entry.project_id === id &&
      row.account.is_cash &&
      row.entry.date >= range.from &&
      row.entry.date <= range.to,
  );
  const received = sum(cash.map((row) => row.line.debit)),
    paid = sum(cash.map((row) => row.line.credit));
  const transactions = s.transactions.filter(
    (tx) => tx.project_id === id && tx.date >= range.from && tx.date <= range.to,
  );
  const query = new URLSearchParams({ project: id, from: range.from, to: range.to });
  return (
    <>
      <div className="page-heading">
        <div>
          <Link href="/projects" className="text-link">
            ← Projects
          </Link>
          <h1>{selected.name}</h1>
          <p>{selected.description || 'Project income, expenses, and supporting records.'}</p>
        </div>
        <div className="button-group">
          <span className="badge">{selected.status}</span>
          {selected.status === 'active' && (
            <Link className="button" href={`/transactions/new?project=${id}`}>
              Add transaction
            </Link>
          )}
        </div>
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
          <button className="secondary">Update project view</button>
        </form>
      </section>
      <div className="metrics project-list">
        {[
          { label: 'Income', value: t.income },
          { label: 'Expenses', value: t.expenses },
          { label: 'Net result', value: t.net },
          { label: 'Net cash movement', value: received - paid },
        ].map((metric) => (
          <article className="metric" key={metric.label}>
            <span>{metric.label}</span>
            <strong>{fmt(metric.value)}</strong>
            <small>
              {range.from} to {range.to}
            </small>
          </article>
        ))}
      </div>
      <p className="notice">
        Allocated cash received: {fmt(received)} · Allocated cash paid: {fmt(paid)}. Cash/bank
        accounts are shared across the business; these are this project’s recorded movements.
      </p>
      <div className="project-tools">
        <Link className="button secondary" href={`/reports?kind=expenses&${query}`}>
          Expense breakdown & PDF
        </Link>
        <Link className="button secondary" href={`/reports?kind=profit-loss&${query}`}>
          Profit and loss
        </Link>
        <Link className="button secondary" href={`/reports?kind=expense-detail&${query}`}>
          Expense details & receipts
        </Link>
        <Link className="text-link" href={`/?project=${id}`}>
          Project dashboard & charts
        </Link>
      </div>
      <section className="card project-list">
        <div className="card-heading">
          <div>
            <h2>Project transactions</h2>
            <p>
              {transactions.length} source records in the selected period. Drafts are excluded from
              financial totals.
            </p>
          </div>
          <Link className="text-link" href={`/transactions?${query}`}>
            Search all project transactions
          </Link>
        </div>
        <div className="table-scroll">
          <table className="entry-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Payee / purpose</th>
                <th>Type</th>
                <th>Status</th>
                <th>Amount</th>
                <th>Receipt</th>
                <th>
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {transactions.slice(0, 20).map((tx) => {
                const files = s.attachments.filter((a) => a.transaction_id === tx.id);
                return (
                  <tr key={tx.id}>
                    <td className="c-meta">{tx.date}</td>
                    <td className="c-main">
                      <Link className="table-link" href={`/transactions/${tx.id}`}>
                        {tx.payee || tx.description}
                      </Link>
                    </td>
                    <td className="c-meta">{tx.kind.replaceAll('_', ' ')}</td>
                    <td className="c-meta">
                      <span className={`badge ${tx.status}`}>{tx.status}</span>
                    </td>
                    <td className="c-amount">{fmt(tx.amount)}</td>
                    <td className={`c-meta${files.length ? '' : ' c-empty'}`}>
                      {files.length
                        ? files.map((a, i) => (
                            <a
                              key={a.id}
                              className="text-link"
                              href={`/api/receipts/${a.id}`}
                              target="_blank"
                              rel="noopener"
                            >
                              {i ? ' · ' : ''}View<span className="mobile-only"> receipt</span>
                              {files.length > 1 ? ` ${i + 1}` : ''}
                            </a>
                          ))
                        : '—'}
                    </td>
                    <td className="c-meta">
                      {(tx.status === 'draft' || tx.status === 'posted') && (
                        <Link
                          className="text-link"
                          href={`/transactions/${tx.id}?edit=1`}
                          aria-label={`Edit ${tx.payee || tx.description}`}
                        >
                          Edit
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!transactions.length && (
          <p className="empty">No transactions for this project and date range yet.</p>
        )}
      </section>
      <details className="card project-list">
        <summary>Edit project or archive/reopen it</summary>
        <p className="small muted">
          Archiving prevents new project entries. Existing transactions and reports remain
          available. Reopen the project to record more work.
        </p>
        <CommandForm
          action="project_update"
          label="Save project"
          fields={[
            { name: 'id', label: 'Project reference', type: 'hidden', defaultValue: id },
            {
              name: 'name',
              label: 'Project name',
              required: true,
              maxLength: 160,
              defaultValue: selected.name,
            },
            {
              name: 'description',
              label: 'Project description',
              type: 'textarea',
              maxLength: 1000,
              defaultValue: selected.description,
            },
            {
              name: 'status',
              label: 'Project status',
              defaultValue: selected.status,
              options: [
                { value: 'active', label: 'Active' },
                { value: 'archived', label: 'Archived' },
              ],
            },
          ]}
        />
      </details>
    </>
  );
}
