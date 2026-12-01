import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  Scale,
  ArrowRight,
  Receipt,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import { snapshot } from '@/lib/server/data';
import { totals, chartData, makeReport } from '@/lib/domain/reports';
import { money } from '@/lib/domain/money';
import { today, monthRange } from '@/lib/domain/validation';
import { ProjectFilter } from '@/components/project-filter';
import { selectedProject, matchesProject, projectName } from '@/lib/domain/projects';
import { Charts } from '@/components/charts';
export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; project?: string }>;
}) {
  const s = await snapshot();
  if (s.membership.role === 'staff') redirect('/transactions');
  const q = await searchParams;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? '')
    ? q.month!
    : today(s.org.timezone).slice(0, 7);
  let project: string | undefined;
  try {
    project = selectedProject(q.project, s.projects);
  } catch (e) {
    return (
      <section className="card">
        <h1>Check your project selection</h1>
        <p>{e instanceof Error ? e.message : 'Invalid project'}</p>
        <Link href="/" className="button">
          View all projects
        </Link>
      </section>
    );
  }
  const projectQuery = project ? `&project=${project}` : '';
  const range = monthRange(`${month}-01`);
  const f = { ...range, basis: s.org.basis, project };
  const t = totals(s, f);
  const fmt = (v: bigint | string) => money(v, s.org.currency, s.org.precision);
  const start = new Date(`${range.from}T12:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() - 5);
  const chart = chartData(s, { ...f, from: start.toISOString().slice(0, 10) });
  chart.categories = chartData(s, f).categories;
  const bills = makeReport(s, 'payables', f);
  const overdue = bills.rows.filter((r) => Number(r[3]) > 0).length;
  const scopedTransactions = s.transactions.filter((t) => matchesProject(t.project_id, project));
  const recent = scopedTransactions.slice(0, 5);
  const missing = scopedTransactions.filter(
    (t) =>
      t.status === 'posted' &&
      ['expense', 'staff_payment', 'bill'].includes(t.kind) &&
      !s.attachments.some((a) => a.transaction_id === t.id),
  );
  const drafts = scopedTransactions.filter((t) => t.status === 'draft');
  const unmatched = s.bank.filter((b) => !s.reconciliations.some((r) => r.bank_line_id === b.id));
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR BUSINESS, AT A GLANCE</span>
          <h1>A little clarity for your day.</h1>
          <p>
            Here’s how{' '}
            {project ? projectName(s.projects, project === 'general' ? null : project) : s.org.name}{' '}
            is doing this month.
          </p>
        </div>
        <form className="month-picker">
          <ProjectFilter projects={s.projects} value={project} />
          <label className="sr-only" htmlFor="month">
            Reporting month
          </label>
          <input id="month" name="month" type="month" defaultValue={month} />
          <button className="secondary small-button">View</button>
        </form>
      </div>
      <div className="metrics">
        {[
          { label: 'Income', value: t.income, icon: ArrowDownLeft, sub: 'Money earned this month' },
          {
            label: 'Expenses',
            value: t.expenses,
            icon: ArrowUpRight,
            sub: 'Business costs this month',
          },
          { label: 'Net result', value: t.net, icon: Scale, sub: 'Income less expenses' },
          {
            label: project ? 'Allocated cash movement' : 'Cash & bank',
            value: t.cash,
            icon: Wallet,
            sub: project ? `Allocated through ${range.to}` : `Balance as of ${range.to}`,
          },
        ].map((m, i) => (
          <article className={`metric ${i === 3 ? 'dark' : ''}`} key={m.label}>
            <div>
              <span>{m.label}</span>
              <m.icon size={19} />
            </div>
            <strong>{fmt(m.value)}</strong>
            <small>{m.sub}</small>
          </article>
        ))}
      </div>
      {project && (
        <p className="notice">
          Cash figures show ledger movements allocated to this project. Cash and bank accounts are
          shared by the business.
        </p>
      )}
      <div className="section-bar">
        <div>
          <h2>The bigger picture</h2>
          <p className="muted">
            {s.org.basis === 'cash'
              ? 'Recognized when money moves.'
              : 'Recognized on journal dates.'}{' '}
            Posted entries only.
          </p>
        </div>
        <Link
          href={`/reports?from=${range.from}&to=${range.to}${projectQuery}`}
          className="text-link"
        >
          Explore reports <ArrowRight size={16} />
        </Link>
      </div>
      <Charts
        data={chart}
        currency={s.org.currency}
        precision={s.org.precision}
        projectView={Boolean(project)}
      />
      <div className="lower-grid">
        <section className="card">
          <div className="card-heading">
            <div>
              <h3>Recent transactions</h3>
              <p>Your latest entries, all in one place.</p>
            </div>
            <Link
              href={project ? `/transactions?project=${project}` : '/transactions'}
              className="text-link"
            >
              View all <ArrowRight size={15} />
            </Link>
          </div>
          {recent.length ? (
            <div className="transaction-list">
              {recent.map((x) => (
                <Link href={`/transactions/${x.id}`} key={x.id} className="transaction-row">
                  <span className={`transaction-icon ${x.kind === 'income' ? 'green' : ''}`}>
                    {x.kind === 'income' ? <ArrowDownLeft size={20} /> : <Receipt size={20} />}
                  </span>
                  <div>
                    <strong>{x.payee || x.description}</strong>
                    <small>
                      {x.date} · {x.kind.replaceAll('_', ' ')}
                    </small>
                  </div>
                  <div className="align-right">
                    <strong>{fmt(x.amount)}</strong>
                    <span className={`badge ${x.status}`}>{x.status}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Receipt />
              <h3>Your first entry is a fresh start.</h3>
              <p>Record a purchase, income, or staff payment in under a minute.</p>
              <Link className="button" href="/transactions/new">
                <Plus size={16} /> Add your first transaction
              </Link>
            </div>
          )}
        </section>
        <aside className="card attention">
          <h3>A few things to check</h3>
          <p className="muted">Small habits make dependable books.</p>
          <Link href={`/transactions?receipt=missing${projectQuery}`}>
            <Receipt size={18} />
            <span>Missing receipts</span>
            <strong>{missing.length}</strong>
          </Link>
          <Link href={`/transactions?status=draft${projectQuery}`}>
            <BookIcon />
            <span>Drafts to review</span>
            <strong>{drafts.length}</strong>
          </Link>
          <Link href="/reconcile">
            <Wallet size={18} />
            <span>Unmatched bank lines (whole business)</span>
            <strong>{unmatched.length}</strong>
          </Link>
          <Link href={`/reports?kind=payables&from=${range.from}&to=${range.to}${projectQuery}`}>
            <Receipt size={18} />
            <span>
              Unpaid bills{overdue ? ` · ${overdue} past due` : ''}
              <small className="small">{bills.totals[0]?.[1]}</small>
            </span>
            <strong>{bills.rows.length}</strong>
          </Link>
          {!missing.length && !drafts.length && !unmatched.length && !bills.rows.length && (
            <p className="notice">
              <CheckCircle2 size={18} /> You’re all caught up.
            </p>
          )}
          <div className="tip">
            <span className="eyebrow">A GOOD DAILY HABIT</span>
            <p>Attach receipts while they’re still handy. Your future self will thank you.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
function BookIcon() {
  return <Receipt size={18} />;
}
