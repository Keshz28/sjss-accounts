import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { projectRange } from '@/lib/server/project-range';
import { totals, ledger } from '@/lib/domain/reports';
import { sum, money } from '@/lib/domain/money';
import { CommandForm } from '@/components/command-form';
import { DeleteEntry } from '@/components/delete-entry';
import { QuotationFiles } from '@/components/quotation-files';
import { quotationSummary } from '@/lib/domain/projects';
import { decimal } from '@/lib/domain/money';
import { today } from '@/lib/domain/validation';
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
  const quote = quotationSummary(s, id);
  const editable = selected.status === 'active';
  const amountHint = `${s.org.currency}, e.g. 25000 or 25000.50`;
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
      <section className="card project-list" id="quotations">
        <div className="card-heading">
          <div>
            <h2>Quoted price &amp; customer balance</h2>
            <p>
              Total of every quotation for this project, less what the customer has paid so far (all
              income recorded on this project, whatever the dates above).
            </p>
          </div>
        </div>
        <div className="metrics three">
          <article className="metric">
            <span>Total quoted</span>
            <strong>{fmt(quote.quoted)}</strong>
            <small>
              {quote.quotations.length} quotation{quote.quotations.length === 1 ? '' : 's'}
            </small>
          </article>
          <article className="metric">
            <span>Paid by customer</span>
            <strong>{fmt(quote.paid)}</strong>
            <small>Recorded on this project, to date</small>
          </article>
          <article className="metric dark">
            <span>{quote.balance < 0n ? 'Overpaid by' : 'Balance to collect'}</span>
            <strong>{fmt(quote.balance < 0n ? -quote.balance : quote.balance)}</strong>
            <small>
              {!quote.quotations.length
                ? 'Add the quoted price below'
                : quote.balance === 0n
                  ? 'Fully paid'
                  : quote.balance < 0n
                    ? 'Customer paid more than quoted'
                    : 'Still to be paid by the customer'}
            </small>
          </article>
        </div>
        {quote.quotations.length > 0 && (
          <div className="table-scroll">
            <table className="quote-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Quotation</th>
                  <th>Amount</th>
                  {editable && (
                    <th>
                      <span className="sr-only">Change</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {quote.quotations.map((q) => (
                  <tr key={q.id}>
                    <td>{q.date}</td>
                    <td className="wrap">
                      {q.description || 'Quotation'}
                      {q.reference && <small className="muted"> · {q.reference}</small>}
                      <QuotationFiles
                        quotationId={q.id}
                        label={`${q.description || 'Quotation'} (${q.date})`}
                        editable={editable}
                        files={s.quotation_files
                          .filter((f) => f.quotation_id === q.id)
                          .map(({ id, filename, size }) => ({ id, filename, size }))}
                      />
                    </td>
                    <td>{fmt(q.amount)}</td>
                    {editable && (
                      <td>
                        <details className="quote-edit">
                          <summary className="text-link">Change</summary>
                          <CommandForm
                            action="quotation_update"
                            label="Save quotation"
                            fields={[
                              {
                                name: 'id',
                                label: 'Quotation',
                                type: 'hidden',
                                defaultValue: q.id,
                              },
                              {
                                name: 'date',
                                label: 'Date',
                                type: 'date',
                                required: true,
                                defaultValue: q.date,
                              },
                              {
                                name: 'amount',
                                label: 'Quoted amount',
                                required: true,
                                inputMode: 'decimal',
                                defaultValue: decimal(q.amount, s.org.precision),
                                hint: amountHint,
                              },
                              {
                                name: 'description',
                                label: 'What it covers',
                                maxLength: 300,
                                defaultValue: q.description,
                              },
                              {
                                name: 'reference',
                                label: 'Quote number',
                                maxLength: 100,
                                defaultValue: q.reference,
                              },
                            ]}
                          />
                          <CommandForm
                            action="quotation_delete"
                            label="Remove this quotation"
                            className="danger-form"
                            confirmText={`Remove the ${fmt(q.amount)} quotation dated ${q.date}? The total quoted will go down by this amount${s.quotation_files.some((f) => f.quotation_id === q.id) ? ', and its attached files will be removed too' : ''}.`}
                            fields={[
                              {
                                name: 'id',
                                label: 'Quotation',
                                type: 'hidden',
                                defaultValue: q.id,
                              },
                            ]}
                          />
                        </details>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={2}>Total quoted</th>
                  <th>{fmt(quote.quoted)}</th>
                  {editable && <th />}
                </tr>
                <tr className="quote-paid">
                  <th colSpan={2}>Less: paid by customer</th>
                  <th>− {fmt(quote.paid)}</th>
                  {editable && <th />}
                </tr>
                <tr className="quote-balance">
                  <th colSpan={2}>
                    {quote.balance < 0n ? 'Overpaid by customer' : 'Remaining to be paid'}
                  </th>
                  <th>{fmt(quote.balance < 0n ? -quote.balance : quote.balance)}</th>
                  {editable && <th />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {editable ? (
          <details className="add-quote" open={!quote.quotations.length}>
            <summary className="button secondary">
              {quote.quotations.length ? 'Add quotation for extra work' : 'Add the quoted price'}
            </summary>
            <CommandForm
              action="quotation"
              label="Add quotation"
              quotationFile="Quotation PDF (optional)"
              fields={[
                { name: 'project_id', label: 'Project', type: 'hidden', defaultValue: id },
                {
                  name: 'date',
                  label: 'Date',
                  type: 'date',
                  required: true,
                  defaultValue: today(s.org.timezone),
                },
                {
                  name: 'amount',
                  label: 'Quoted amount',
                  required: true,
                  inputMode: 'decimal',
                  hint: amountHint,
                },
                {
                  name: 'description',
                  label: 'What it covers (optional)',
                  maxLength: 300,
                  placeholder: quote.quotations.length
                    ? 'e.g. Extra wiring, 2nd floor'
                    : 'Original quotation',
                },
                { name: 'reference', label: 'Quote number (optional)', maxLength: 100 },
              ]}
            />
          </details>
        ) : (
          <p className="small muted">Reopen this project to add or change quotations.</p>
        )}
      </section>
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
                  <span className="sr-only">Edit or delete</span>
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
                    <td className="c-meta row-actions">
                      {(tx.status === 'draft' || tx.status === 'posted') && (
                        <Link
                          className="text-link"
                          href={`/transactions/${tx.id}?edit=1`}
                          aria-label={`Edit ${tx.payee || tx.description}`}
                        >
                          Edit
                        </Link>
                      )}
                      {(tx.status === 'draft' || tx.status === 'posted') && (
                        <DeleteEntry
                          id={tx.id}
                          name={tx.payee || tx.description}
                          amount={fmt(tx.amount)}
                          posted={tx.status === 'posted'}
                        />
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
