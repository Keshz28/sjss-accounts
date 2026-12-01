import Link from 'next/link';
import { Download, FileText } from 'lucide-react';
import { redirect } from 'next/navigation';
import { snapshot } from '@/lib/server/data';
import { reportFilters } from '@/lib/server/report-filters';
import { makeReport, reportNames } from '@/lib/domain/reports';
import { ProjectFilter } from '@/components/project-filter';
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const q = await searchParams;
  let selection;
  try {
    selection = reportFilters(q, s);
  } catch (e) {
    return (
      <section className="card">
        <h1>Check your report filters</h1>
        <p role="alert">{e instanceof Error ? e.message : 'Invalid filters'}</p>
        <Link href="/reports" className="button">
          Reset filters
        </Link>
      </section>
    );
  }
  const { kind, filters: f } = selection;
  let report;
  try {
    report = makeReport(s, kind, f);
  } catch (e) {
    return (
      <section className="card">
        <h1>Report unavailable</h1>
        <p>{e instanceof Error ? e.message : 'Access required'}</p>
      </section>
    );
  }
  const payroll = ['owner', 'admin'].includes(s.membership.role) || s.membership.payroll_access;
  const params = new URLSearchParams({
    kind,
    ...Object.fromEntries(Object.entries(f).filter((e): e is [string, string] => Boolean(e[1]))),
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">FROM RECORDS TO UNDERSTANDING</span>
          <h1>Reports</h1>
          <p>The same ledger. A clearer perspective.</p>
        </div>
        <div className="button-group">
          <a className="button secondary" href={`/api/reports?${params}&format=csv`}>
            <Download size={17} /> CSV
          </a>
          <a className="button" href={`/api/reports?${params}&format=pdf`}>
            <FileText size={17} /> Download PDF
          </a>
        </div>
      </div>
      <section className="card">
        <form className="report-filters">
          <div className="form-grid">
            <ProjectFilter projects={s.projects} value={f.project} />
            <label>
              Report
              <select name="kind" defaultValue={kind}>
                {Object.entries(reportNames)
                  .filter(([k]) => k !== 'staff' || payroll)
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Reporting basis
              <select name="basis" defaultValue={f.basis}>
                <option value="cash">Cash</option>
                <option value="accrual">Accrual</option>
              </select>
            </label>
            <label>
              From
              <input type="date" name="from" defaultValue={f.from} required />
            </label>
            <label>
              To / as-of date
              <input type="date" name="to" defaultValue={f.to} required />
            </label>
          </div>
          <details>
            <summary>Account, payee, staff & payment filters</summary>
            <p className="small muted">
              Dimension filters apply to expenses, profit and loss, journal detail, and staff
              reports. Balance sheet and trial balance use the whole ledger.
            </p>
            <div className="form-grid">
              <label>
                Account / category
                <select name="account" defaultValue={f.account ?? ''}>
                  <option value="">All accounts</option>
                  {s.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Payee / vendor
                <select name="payee" defaultValue={f.payee ?? ''}>
                  <option value="">All payees</option>
                  {[...new Set(s.transactions.map((t) => t.payee).filter(Boolean))]
                    .sort()
                    .map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                </select>
              </label>
              {payroll && (
                <label>
                  Staff
                  <select name="staff" defaultValue={f.staff ?? ''}>
                    <option value="">All staff</option>
                    {s.staff.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Payment method
                <select name="method" defaultValue={f.method ?? ''}>
                  <option value="">All methods</option>
                  {['cash', 'bank_transfer', 'card', 'other', 'unpaid'].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
          </details>
          <button className="secondary">Update report</button>
        </form>
      </section>
      <section className="card report-paper">
        <div className="report-title">
          <span className="eyebrow">{report.business}</span>
          <h2>{report.title}</h2>
          <p>
            {report.period} · {report.currency} · {report.basis}
          </p>
          <small className="muted">
            Generated {report.generated} · {report.filters}
          </small>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {report.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
                {report.sourceIds && <th>Source</th>}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                  {report.sourceIds && (
                    <td>
                      {report.sourceIds[i] ? (
                        <Link className="text-link" href={`/transactions/${report.sourceIds[i]}`}>
                          Entry & receipts
                        </Link>
                      ) : (
                        'Restricted source'
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!report.rows.length && (
          <div className="empty">
            <FileText />
            <h3>No entries for this period</h3>
            <p>Post transactions or choose another date range.</p>
          </div>
        )}
        <dl className="report-totals">
          {report.totals.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="report-note">{report.note}</p>
      </section>
    </>
  );
}
