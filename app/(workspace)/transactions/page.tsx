import Link from 'next/link';
import { Plus, Search, Paperclip } from 'lucide-react';
import { snapshot } from '@/lib/server/data';
import { money } from '@/lib/domain/money';
import { matchesProject, projectName } from '@/lib/domain/projects';
import { ProjectFilter } from '@/components/project-filter';
import { DeleteEntry } from '@/components/delete-entry';
export default async function Transactions({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await snapshot(),
    q = await searchParams;
  const search = (q.q ?? '').toLowerCase();
  const matched = (id: string) =>
    s.entries.some(
      (e) =>
        e.transaction_id === id &&
        s.lines.some(
          (l) => l.entry_id === e.id && s.reconciliations.some((r) => r.journal_line_id === l.id),
        ),
    );
  const rows = s.transactions.filter(
    (t) =>
      matchesProject(t.project_id, q.project) &&
      (!search ||
        [t.description, t.payee, t.reference, t.tags].some((x) =>
          x.toLowerCase().includes(search),
        )) &&
      (!q.status || (q.status === 'reconciled' ? matched(t.id) : t.status === q.status)) &&
      (!q.kind || t.kind === q.kind) &&
      (!q.from || t.date >= q.from) &&
      (!q.to || t.date <= q.to) &&
      (q.receipt !== 'missing' || !s.attachments.some((a) => a.transaction_id === t.id)),
  );
  const pages = Math.max(1, Math.ceil(rows.length / 20)),
    page = Math.min(pages, Math.max(1, Number.parseInt(q.page ?? '1') || 1));
  const link = (p: number) => {
    const params = new URLSearchParams(
      Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])),
    );
    params.set('page', String(p));
    return `/transactions?${params}`;
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR DAILY RECORD</span>
          <h1>Transactions</h1>
          <p>A clear trail of every purchase, payment, and receipt.</p>
        </div>
        <Link
          href={
            q.project && q.project !== 'general'
              ? `/transactions/new?project=${q.project}`
              : '/transactions/new'
          }
          className="button"
        >
          <Plus size={17} /> Add transaction
        </Link>
      </div>
      <section className="card">
        <form className="filters">
          <ProjectFilter projects={s.projects} value={q.project} />
          <label className="search-field">
            <span className="sr-only">Search transactions</span>
            <Search size={17} />
            <input name="q" defaultValue={q.q} placeholder="Search payee, purpose, reference…" />
          </label>
          <label>
            Status
            <select name="status" defaultValue={q.status ?? ''}>
              <option value="">All states</option>
              {['draft', 'posted', 'reversed', 'reconciled'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select name="kind" defaultValue={q.kind ?? ''}>
              <option value="">All types</option>
              {[
                'expense',
                'income',
                'staff_payment',
                'transfer',
                'contribution',
                'drawing',
                'refund',
                'credit_note',
                'bill',
                'bill_payment',
                'adjustment',
              ].map((x) => (
                <option value={x} key={x}>
                  {x.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input name="from" type="date" defaultValue={q.from} />
          </label>
          <label>
            To
            <input name="to" type="date" defaultValue={q.to} />
          </label>
          <label>
            Receipts
            <select name="receipt" defaultValue={q.receipt ?? ''}>
              <option value="">All</option>
              <option value="missing">Missing</option>
            </select>
          </label>
          <button className="secondary">Filter</button>
          <Link href="/transactions" className="text-link">
            Reset
          </Link>
        </form>
        <div className="table-scroll">
          <table className="entry-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Payee / purpose</th>
                <th>Type</th>
                <th>Project</th>
                <th>Reference</th>
                <th>State</th>
                <th>Receipt</th>
                <th className="align-right">Amount</th>
                <th>
                  <span className="sr-only">Edit or delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice((page - 1) * 20, page * 20).map((t) => (
                <tr key={t.id}>
                  <td className="c-meta">{t.date}</td>
                  <td className="c-main">
                    <Link className="table-link" href={`/transactions/${t.id}`}>
                      {t.payee || t.description}
                    </Link>
                    {t.payee && <small>{t.description}</small>}
                  </td>
                  <td className="c-meta">{t.kind.replaceAll('_', ' ')}</td>
                  <td className="c-meta">
                    {t.project_id ? (
                      <Link className="text-link" href={`/projects/${t.project_id}`}>
                        {projectName(s.projects, t.project_id)}
                      </Link>
                    ) : (
                      'General / business-wide'
                    )}
                  </td>
                  <td className={`c-meta${t.reference ? '' : ' c-empty'}`}>{t.reference || '—'}</td>
                  <td className="c-meta">
                    <span className={`badge ${matched(t.id) ? 'reconciled' : t.status}`}>
                      {matched(t.id) ? 'reconciled' : t.status}
                    </span>
                  </td>
                  <td className="c-meta">
                    {s.attachments.some((a) => a.transaction_id === t.id) ? (
                      <span aria-label="Receipt attached">
                        <Paperclip size={16} />
                        <span className="mobile-only"> Receipt</span>
                      </span>
                    ) : (
                      <span className="muted small">No receipt</span>
                    )}
                  </td>
                  <td className="align-right tabular c-amount">
                    {money(t.amount, s.org.currency, s.org.precision)}
                  </td>
                  <td className="c-meta row-actions">
                    {(t.status === 'draft' ||
                      (t.status === 'posted' && s.membership.role !== 'staff')) && (
                      <Link
                        className="text-link"
                        href={`/transactions/${t.id}?edit=1`}
                        aria-label={`Edit ${t.payee || t.description}`}
                      >
                        Edit
                      </Link>
                    )}
                    {((t.status === 'draft' &&
                      (s.membership.role !== 'staff' || t.created_by === s.membership.user_id)) ||
                      (t.status === 'posted' && s.membership.role !== 'staff')) && (
                      <DeleteEntry
                        id={t.id}
                        name={t.payee || t.description}
                        amount={money(t.amount, s.org.currency, s.org.precision)}
                        posted={t.status === 'posted'}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <div className="empty">
            <h3>No transactions here yet</h3>
            <p>Add an entry or adjust your filters.</p>
            <Link href="/transactions/new" className="button">
              Add transaction
            </Link>
          </div>
        )}
        <div className="pagination">
          <span>
            {rows.length} entries · Page {page} of {pages}
          </span>
          <div>
            {page > 1 && <Link href={link(page - 1)}>← Previous</Link>}
            {page < pages && <Link href={link(page + 1)}>Next →</Link>}
          </div>
        </div>
      </section>
    </>
  );
}
