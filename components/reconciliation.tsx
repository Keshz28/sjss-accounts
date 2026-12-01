'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Upload, Check, Link2 } from 'lucide-react';
import type { Snapshot } from '@/lib/domain/types';
import { parseCsv, importRows, type ImportRow } from '@/lib/domain/import';
import { money, sum } from '@/lib/domain/money';
import { ledger } from '@/lib/domain/reports';
import { command } from '@/lib/server/actions';
export function ReconciliationWorkspace({ s }: { s: Snapshot }) {
  const hydrated = useHydrated();
  const [account, setAccount] = useState(s.accounts.find((a) => a.code === '1010')?.id ?? '');
  const [csv, setCsv] = useState<ReturnType<typeof parseCsv> | null>(null);
  const [preview, setPreview] = useState<ImportRow[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const bank = s.bank.filter((b) => b.account_id === account);
  const lines = ledger(s).filter((l) => l.account.id === account);
  const reversedEntries = new Set(s.entries.flatMap((e) => (e.reversal_of ? [e.reversal_of] : [])));
  const unmatched = lines.filter(
    (l) =>
      !s.reconciliations.some((r) => r.journal_line_id === l.line.id) &&
      !l.entry.reversal_of &&
      !reversedEntries.has(l.entry.id),
  );
  const fmt = (n: string | bigint) => money(n, s.org.currency, s.org.precision);
  const statement = sum(bank.map((b) => b.amount)),
    book = sum(lines.map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)));
  return (
    <fieldset className="form-boundary" disabled={!hydrated}>
      <div className="stack">
        <section className="card">
          <div className="card-heading">
            <div>
              <h2>Import a bank statement</h2>
              <p>
                Statement lines stay separate from your ledger. Importing never posts transactions.
              </p>
            </div>
            <Upload size={22} />
          </div>
          <div className="form-grid">
            <label>
              Cash / bank account
              <select
                value={account}
                onChange={(e) => {
                  setAccount(e.target.value);
                  setPreview([]);
                }}
              >
                {s.accounts
                  .filter((a) => a.is_cash)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Statement CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  setMessage('');
                  setPreview([]);
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 1024 * 1024) {
                    setMessage('Choose a CSV up to 1 MB.');
                    return;
                  }
                  try {
                    setCsv(parseCsv(await file.text()));
                  } catch (e) {
                    setMessage(e instanceof Error ? e.message : 'Invalid CSV');
                  }
                }}
              />
            </label>
          </div>
          <p className="field-hint">
            Use a signed amount column: money in is positive, money out is negative. Map the
            columns, check the preview, then import. Up to 1,000 rows per batch.
          </p>
          {csv && (
            <form
              method="post"
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                setMessage('');
                const f = new FormData(e.currentTarget);
                try {
                  setPreview(
                    importRows(
                      csv.rows,
                      {
                        date: String(f.get('date')),
                        description: String(f.get('description')),
                        amount: String(f.get('amount')),
                        reference: String(f.get('reference')),
                        dateFormat: String(f.get('dateFormat')),
                      },
                      s.org.precision,
                    ),
                  );
                } catch (e) {
                  setMessage(e instanceof Error ? e.message : 'Check column mapping.');
                }
              }}
            >
              <div className="form-grid">
                {['date', 'description', 'amount', 'reference'].map((key) => (
                  <label key={key}>
                    {key} column
                    <select
                      name={key}
                      defaultValue={csv.headers.find((h) => h.toLowerCase().includes(key)) ?? ''}
                    >
                      <option value="">
                        {key === 'reference' ? 'No reference' : 'Choose column'}
                      </option>
                      {csv.headers.map((h) => (
                        <option key={h}>{h}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Date format
                  <select name="dateFormat">
                    <option>YYYY-MM-DD</option>
                    <option>DD/MM/YYYY</option>
                  </select>
                </label>
              </div>
              <button className="secondary">Preview and validate</button>
            </form>
          )}
          {preview.length > 0 && (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Reference</th>
                      <th>Signed amount</th>
                      <th>Check</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 50).map((r, i) => (
                      <tr key={i}>
                        <td>{r.date}</td>
                        <td>{r.description}</td>
                        <td>{r.reference}</td>
                        <td>{fmt(r.amount)}</td>
                        <td>{r.duplicate ? 'Likely duplicate — will skip' : 'Ready'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted">
                {preview.length} validated rows. Showing the first 50. Identical
                account/date/description/reference/amount rows are skipped, including earlier
                imports. Distinct legitimate payments need distinct bank references.
              </p>
              <button
                disabled={busy}
                onClick={async () => {
                  if (
                    !window.confirm(
                      `Import ${preview.length} rows into this bank account? No journals will be posted.`,
                    )
                  )
                    return;
                  setBusy(true);
                  const r = await command('import_bank', {
                    account_id: account,
                    rows: preview.map((row) => ({
                      date: row.date,
                      description: row.description,
                      reference: row.reference,
                      amount: row.amount,
                    })),
                  });
                  setMessage(r.message);
                  setBusy(false);
                  if (r.ok) {
                    setPreview([]);
                    setCsv(null);
                    router.refresh();
                  }
                }}
              >
                Import validated statement
              </button>
            </>
          )}
        </section>
        {message && (
          <p role="status" className="notice">
            {message}
          </p>
        )}
        <div className="metrics three">
          <article className="metric">
            <span>Imported statement movement</span>
            <strong>{fmt(statement)}</strong>
            <small>All imported dates for selected account</small>
          </article>
          <article className="metric">
            <span>Ledger movement</span>
            <strong>{fmt(book)}</strong>
            <small>All posted dates for selected account</small>
          </article>
          <article className="metric">
            <span>Unexplained movement difference</span>
            <strong>{fmt(statement - book)}</strong>
            <small>Never adjusted automatically</small>
          </article>
        </div>
        <section className="card">
          <div className="card-heading">
            <div>
              <h2>Match statement lines</h2>
              <p>
                Choose an exact-amount ledger entry. Confirm dates and references before matching.
              </p>
            </div>
            <Link2 size={22} />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Statement description</th>
                  <th>Amount</th>
                  <th>Ledger match</th>
                </tr>
              </thead>
              <tbody>
                {bank.map((b) => {
                  const match = s.reconciliations.find((r) => r.bank_line_id === b.id);
                  const candidates = unmatched.filter(
                    (l) => BigInt(l.line.debit) - BigInt(l.line.credit) === BigInt(b.amount),
                  );
                  return (
                    <tr key={b.id}>
                      <td>{b.date}</td>
                      <td>
                        {b.description}
                        <small>{b.reference}</small>
                      </td>
                      <td>{fmt(b.amount)}</td>
                      <td>
                        {match ? (
                          <div className="button-group">
                            <span className="badge reconciled">
                              <Check size={13} /> Reconciled
                            </span>
                            {['owner', 'admin'].includes(s.membership.role) && (
                              <button
                                disabled={busy}
                                className="text-button"
                                onClick={async () => {
                                  const reason = window.prompt('Reason for removing this match:');
                                  if (!reason) return;
                                  setBusy(true);
                                  const r = await command('unmatch', { id: match.id, reason });
                                  setMessage(r.message);
                                  setBusy(false);
                                  router.refresh();
                                }}
                              >
                                Unmatch
                              </button>
                            )}
                          </div>
                        ) : candidates.length ? (
                          <form
                            method="post"
                            className="inline-form"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const d = new FormData(e.currentTarget);
                              if (
                                !window.confirm(
                                  'Confirm this statement line and ledger entry describe the same payment?',
                                )
                              )
                                return;
                              setBusy(true);
                              const r = await command('match', {
                                bank_line_id: b.id,
                                journal_line_id: d.get('line'),
                              });
                              setMessage(r.message);
                              setBusy(false);
                              router.refresh();
                            }}
                          >
                            <select name="line" aria-label={`Match for ${b.description}`}>
                              {candidates.map((l) => (
                                <option key={l.line.id} value={l.line.id}>
                                  {l.entry.date} · {l.entry.description} ·{' '}
                                  {l.tx?.reference || l.entry.id.slice(0, 8)}
                                </option>
                              ))}
                            </select>
                            <button className="secondary small-button" disabled={busy}>
                              Match
                            </button>
                          </form>
                        ) : (
                          <span className="muted">
                            No exact-amount entry. Record or review it first.
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!bank.length && <p className="empty">No statement lines imported for this account.</p>}
        </section>
        <section className="card">
          <h2>Unmatched ledger entries</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Signed amount</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {unmatched.map((l) => (
                  <tr key={l.line.id}>
                    <td>{l.entry.date}</td>
                    <td>{l.entry.description}</td>
                    <td>{fmt(BigInt(l.line.debit) - BigInt(l.line.credit))}</td>
                    <td>
                      {l.tx ? (
                        <a className="text-link" href={`/transactions/${l.tx.id}`}>
                          View entry
                        </a>
                      ) : (
                        'Restricted source'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!unmatched.length && <p className="empty">No unmatched active ledger entries.</p>}
          <p className="small muted">
            Reversed journals cancel each other and are excluded from match candidates. Reports
            retain their original dates and effects.
          </p>
        </section>
      </div>
    </fieldset>
  );
}
