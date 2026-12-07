import { transactionFormData } from '@/components/form-data';
import { projectName } from '@/lib/domain/projects';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { snapshot, context } from '@/lib/server/data';
import { asUser } from '@/lib/server/db';
import { TransactionForm } from '@/components/transaction-form';
import { TransactionActions } from '@/components/transaction-actions';
import { DeleteEntry } from '@/components/delete-entry';
import { money } from '@/lib/domain/money';
import { today } from '@/lib/domain/validation';
export default async function Detail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const s = await snapshot();
  const id = (await params).id;
  const t =
    s.transactions.find((t) => t.id === id) ?? s.deleted?.transactions.find((t) => t.id === id);
  if (!t) notFound();
  const deleted = Boolean(t.deleted_at);
  const canDelete =
    !deleted &&
    ((t.status === 'draft' &&
      (s.membership.role !== 'staff' || t.created_by === s.membership.user_id)) ||
      (t.status === 'posted' && s.membership.role !== 'staff'));
  const editing = Boolean((await searchParams).edit);
  if (t.status === 'draft' && editing && !deleted)
    return (
      <>
        <h1>Edit draft</h1>
        <TransactionForm s={transactionFormData(s, id)} initial={t} />
      </>
    );
  if (t.status === 'posted' && editing && !deleted && s.membership.role !== 'staff')
    return (
      <>
        <div className="page-heading">
          <div>
            <Link href={`/transactions/${id}`} className="text-link">
              ← Back to entry
            </Link>
            <h1>Edit entry</h1>
            <p>
              Change anything, including the type. When you save, the original is cancelled on its
              own date and replaced by this version, so reports update as if it had been right from
              the start. Receipts are carried over.
            </p>
          </div>
        </div>
        <TransactionForm s={transactionFormData(s, id)} initial={t} replaces={id} />
      </>
    );
  const fmt = (n: string) => money(n, s.org.currency, s.org.precision);
  // An edited entry's reversal reason names its corrected replacement. Audit history is
  // visible to owners/admins only; for others the link is simply not shown.
  let replacement: string | undefined;
  if (t.status === 'reversed' && !deleted) {
    const { user } = await context();
    const [row] = await asUser(user.id, (sql) =>
      sql<{ reason: string }>(
        `select after_value->>'reason' as reason from public.audit_events
          where org_id = $1 and record_id = $2 and action = 'transaction.reversed'
          order by created_at desc limit 1`,
        [s.org.id, id],
      ),
    ).catch(() => []);
    replacement = row?.reason?.match(/replaced by corrected entry ([0-9a-f-]{36})/)?.[1];
  }
  const entries = (deleted ? (s.deleted?.entries ?? []) : s.entries).filter(
    (e) => e.transaction_id === id,
  );
  const journalLines = deleted ? (s.deleted?.lines ?? []) : s.lines;
  const p = s.payroll.find((p) => p.transaction_id === id);
  const items = s.splits
    .filter((x) => x.transaction_id === id)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return (
    <>
      <div className="page-heading">
        <div>
          <Link href="/transactions" className="text-link">
            ← Transactions
          </Link>
          <h1>{t.payee || t.description}</h1>
          <p>
            {t.date} · {t.kind.replaceAll('_', ' ')} · {t.reference || 'No reference'}
          </p>
        </div>
        <span className={`badge ${deleted ? 'reversed' : t.status}`}>
          {deleted ? 'deleted' : t.status}
        </span>
      </div>
      {deleted && (
        <p className="notice" role="status">
          This entry was deleted on {t.deleted_at!.slice(0, 10)}
          {t.deleted_reason ? ` (${t.deleted_reason})` : ''}. It no longer counts in any total,
          report or project.
          {entries.length > 0 &&
            ' It had been posted, so it was cancelled by an opposite journal on its own date, shown below.'}
        </p>
      )}
      <div className="detail-grid">
        <div className="stack">
          <section className="card">
            <span className="eyebrow">TRANSACTION TOTAL</span>
            <h2 className="big-number">{fmt(t.amount)}</h2>
            <p>{t.description}</p>
            <dl className="detail-list">
              <dt>Project</dt>
              <dd>
                {t.project_id ? (
                  <Link className="text-link" href={`/projects/${t.project_id}`}>
                    {projectName(s.projects, t.project_id)}
                  </Link>
                ) : (
                  'General / business-wide'
                )}
              </dd>
              <dt>Payment</dt>
              <dd>
                {s.accounts.find((a) => a.id === t.payment_account_id)?.name ?? 'Manual journal'} ·{' '}
                {t.payment_method.replaceAll('_', ' ')}
              </dd>
              <dt>Currency</dt>
              <dd>{t.currency}</dd>
              <dt>Included tax</dt>
              <dd>
                {fmt(t.tax_amount)} {t.tax_code} {t.tax_rate}
              </dd>
              <dt>Tags</dt>
              <dd>{t.tags || '—'}</dd>
              <dt>Notes</dt>
              <dd>{t.notes || '—'}</dd>
              <dt>Source ID</dt>
              <dd className="small wrap">{t.id}</dd>
            </dl>
            {t.status === 'draft' && !deleted && (
              <Link href={`?edit=1`} className="button secondary">
                Edit draft
              </Link>
            )}
            {t.status === 'posted' && !deleted && s.membership.role !== 'staff' && (
              <Link href={`?edit=1`} className="button secondary">
                Edit entry
              </Link>
            )}
            {t.status === 'reversed' && replacement && (
              <p className="notice">
                This entry was edited.{' '}
                <Link className="text-link" href={`/transactions/${replacement}`}>
                  View the corrected entry
                </Link>
              </p>
            )}
          </section>
          {items.length > 1 || items.some((x) => x.item) ? (
            <section className="card">
              <h2>Items</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Category</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((x) => (
                      <tr key={x.id}>
                        <td>{x.item || '—'}</td>
                        <td>{s.accounts.find((a) => a.id === x.account_id)?.name}</td>
                        <td>{fmt(x.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
          {p && (
            <section className="card">
              <h2>Staff payment breakdown</h2>
              <p>
                {s.staff.find((x) => x.id === p.staff_id)?.name} · {p.period_start} to{' '}
                {p.period_end}
              </p>
              <dl className="detail-list">
                {(
                  ['gross', 'additions', 'reimbursements', 'deductions', 'employer', 'net'] as const
                ).map((k) => (
                  <div className="contents" key={k}>
                    <dt>{k}</dt>
                    <dd>{fmt(p[k])}</dd>
                  </div>
                ))}
              </dl>
              <p className="small muted">
                {p.statutory_note || 'Manually recorded. No statutory calculations.'}
              </p>
            </section>
          )}
          <section className="card">
            <h2>Journal trail</h2>
            {entries.length ? (
              entries.map((e) => (
                <div key={e.id}>
                  <p>
                    <span className={`badge ${e.reversal_of ? 'reversed' : 'posted'}`}>
                      {e.reversal_of ? 'Reversal' : 'Original'}
                    </span>{' '}
                    {e.date} · {e.id.slice(0, 8)}
                  </p>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Account</th>
                          <th>Debit</th>
                          <th>Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {journalLines
                          .filter((l) => l.entry_id === e.id)
                          .map((l) => (
                            <tr key={l.id}>
                              <td>{s.accounts.find((a) => a.id === l.account_id)?.name}</td>
                              <td>{fmt(l.debit)}</td>
                              <td>{fmt(l.credit)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            ) : (
              <p className="muted">This draft has not affected the ledger or reports.</p>
            )}
          </section>
        </div>
        <aside className="stack">
          <section className="card">
            <h2>Documents & actions</h2>
            {s.attachments
              .filter((a) => a.transaction_id === id)
              .map((a) => (
                <div key={a.id} className="receipt-item">
                  {a.mime.startsWith('image/') && (
                    <a href={`/api/receipts/${a.id}`} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked file */}
                      <img
                        src={`/api/receipts/${a.id}`}
                        alt={`Receipt: ${a.filename}`}
                        className="receipt-preview"
                        loading="lazy"
                      />
                    </a>
                  )}
                  <p>
                    <a
                      href={`/api/receipts/${a.id}`}
                      target="_blank"
                      rel="noopener"
                      className="text-link"
                    >
                      {a.mime === 'application/pdf' ? 'Open PDF' : 'Open full size'} · {a.filename}
                    </a>
                    <small>
                      {Math.ceil(a.size / 1024)} KB · Private ·{' '}
                      <a href={`/api/receipts/${a.id}?download=1`} className="text-link">
                        Download
                      </a>
                    </small>
                  </p>
                </div>
              ))}
            {!s.attachments.some((a) => a.transaction_id === id) && (
              <p className="notice">No receipt attached yet.</p>
            )}
            {!deleted && (
              <TransactionActions
                id={id}
                version={t.version}
                status={t.status}
                date={today(s.org.timezone)}
                canPost={s.membership.role !== 'staff'}
              />
            )}
            {canDelete && (
              <DeleteEntry
                id={id}
                name={t.payee || t.description}
                amount={fmt(t.amount)}
                posted={t.status === 'posted'}
                withReason
                after={t.project_id ? `/projects/${t.project_id}` : '/transactions'}
              />
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
