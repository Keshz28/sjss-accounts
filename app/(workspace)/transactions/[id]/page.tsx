import { transactionFormData } from '@/components/form-data';
import { projectName } from '@/lib/domain/projects';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { TransactionForm } from '@/components/transaction-form';
import { TransactionActions } from '@/components/transaction-actions';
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
  const t = s.transactions.find((t) => t.id === id);
  if (!t) notFound();
  if (t.status === 'draft' && (await searchParams).edit)
    return (
      <>
        <h1>Edit draft</h1>
        <TransactionForm s={transactionFormData(s, id)} initial={t} />
      </>
    );
  const fmt = (n: string) => money(n, s.org.currency, s.org.precision);
  const entries = s.entries.filter((e) => e.transaction_id === id);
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
        <span className={`badge ${t.status}`}>{t.status}</span>
      </div>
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
            {t.status === 'draft' && (
              <Link href={`?edit=1`} className="button secondary">
                Edit draft
              </Link>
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
                        {s.lines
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
                <p key={a.id}>
                  <a href={`/api/receipts/${a.id}`} className="text-link">
                    ↓ {a.filename}
                  </a>
                  <small>{Math.ceil(a.size / 1024)} KB · Private</small>
                </p>
              ))}
            {!s.attachments.some((a) => a.transaction_id === id) && (
              <p className="notice">No receipt attached yet.</p>
            )}
            <TransactionActions
              id={id}
              version={t.version}
              status={t.status}
              date={today(s.org.timezone)}
              canPost={s.membership.role !== 'staff'}
            />
          </section>
        </aside>
      </div>
    </>
  );
}
