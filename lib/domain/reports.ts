import type { Snapshot, JournalLine, JournalEntry } from './types';
import { money, sum } from './money';
import { monthRange } from './validation';
import { matchesProject, projectName } from './projects';
export type ReportKind =
  | 'expenses'
  | 'profit-loss'
  | 'balance-sheet'
  | 'cash-movement'
  | 'trial-balance'
  | 'general-ledger'
  | 'journals'
  | 'expense-detail'
  | 'reconciliation'
  | 'payables'
  | 'staff';
export const reportNames: Record<ReportKind, string> = {
  expenses: 'Monthly expenses',
  'profit-loss': 'Profit and loss',
  'balance-sheet': 'Balance sheet',
  'cash-movement': 'Cash movement',
  'trial-balance': 'Trial balance',
  'general-ledger': 'General ledger',
  journals: 'Journal report',
  'expense-detail': 'Expense transaction detail',
  reconciliation: 'Bank reconciliation',
  payables: 'Accounts payable aging',
  staff: 'Staff payment summary',
};
export interface Filters {
  from: string;
  to: string;
  basis: 'cash' | 'accrual';
  account?: string;
  payee?: string;
  staff?: string;
  method?: string;
  project?: string;
}
export interface Report {
  title: string;
  business: string;
  currency: string;
  period: string;
  basis: string;
  generated: string;
  filters: string;
  columns: string[];
  rows: string[][];
  totals: string[][];
  note: string;
  sourceIds?: string[];
}
interface RecordLine {
  line: JournalLine;
  entry: JournalEntry;
  account: Snapshot['accounts'][number];
  tx?: Snapshot['transactions'][number];
}
export function ledger(s: Snapshot): RecordLine[] {
  const entries = new Map(s.entries.map((e) => [e.id, e]));
  const accounts = new Map(s.accounts.map((a) => [a.id, a]));
  const txs = new Map(s.transactions.map((t) => [t.id, t]));
  return s.lines.flatMap((line) => {
    const entry = entries.get(line.entry_id),
      account = accounts.get(line.account_id);
    return entry && account ? [{ line, entry, account, tx: txs.get(entry.transaction_id) }] : [];
  });
}
function dimensions(l: RecordLine, f: Filters) {
  return (
    matchesProject(l.entry.project_id, f.project) &&
    (!f.account || l.account.id === f.account) &&
    (!f.payee || l.tx?.payee === f.payee) &&
    (!f.staff || l.tx?.staff_id === f.staff) &&
    (!f.method || l.tx?.payment_method === f.method)
  );
}
/** Cash recognition is derived from posted cash movements. Full bill settlement carries original splits.
 * Staff withholding is recognized only as paid; no automatic statutory cash-basis remittance allocation. */
export function nominal(s: Snapshot, basis: 'cash' | 'accrual'): RecordLine[] {
  const all = ledger(s);
  if (basis === 'accrual') return all.filter((l) => ['income', 'expense'].includes(l.account.type));
  const output: RecordLine[] = [];
  const byEntry = new Map<string, RecordLine[]>();
  for (const line of all) {
    const group = byEntry.get(line.entry.id) ?? [];
    group.push(line);
    byEntry.set(line.entry.id, group);
  }
  const originals = new Map(
    s.entries.filter((e) => !e.reversal_of).map((e) => [e.transaction_id, e]),
  );
  for (const entry of s.entries) {
    const lines = byEntry.get(entry.id) ?? [];
    const cash = sum(
      lines
        .filter((l) => l.account.is_cash)
        .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
    );
    if (cash === 0n) continue;
    const tx = lines[0]?.tx;
    if (tx?.kind === 'bill_payment' && tx.related_id) {
      const origin = originals.get(tx.related_id);
      if (origin)
        for (const l of (byEntry.get(origin.id) ?? []).filter((l) => l.account.type === 'expense'))
          output.push({
            ...l,
            entry,
            tx,
            line: {
              ...l.line,
              debit: entry.reversal_of ? l.line.credit : l.line.debit,
              credit: entry.reversal_of ? l.line.debit : l.line.credit,
            },
          });
      continue;
    }
    const candidates = lines.filter((l) => ['income', 'expense'].includes(l.account.type));
    const expenseTotal = sum(
      candidates
        .filter((l) => l.account.type === 'expense')
        .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
    );
    const incomeTotal = sum(
      candidates
        .filter((l) => l.account.type === 'income')
        .map((l) => BigInt(l.line.credit) - BigInt(l.line.debit)),
    );
    // Withholding/contributions in a staff-payment journal remain liabilities until paid.
    if (
      candidates.length === 1 &&
      expenseTotal !== 0n &&
      incomeTotal === 0n &&
      ((expenseTotal > 0n && cash < 0n) || (expenseTotal < 0n && cash > 0n)) &&
      abs(cash) < abs(expenseTotal)
    ) {
      const l = candidates[0];
      output.push({
        ...l,
        line: {
          ...l.line,
          debit: cash < 0n ? String(-cash) : '0',
          credit: cash > 0n ? String(cash) : '0',
        },
      });
    } else output.push(...candidates);
  }
  return output;
}
function abs(n: bigint) {
  return n < 0n ? -n : n;
}
export function totals(s: Snapshot, f: Filters) {
  const n = nominal(s, f.basis).filter(
    (l) => l.entry.date >= f.from && l.entry.date <= f.to && dimensions(l, f),
  );
  const income = sum(
    n
      .filter((l) => l.account.type === 'income')
      .map((l) => BigInt(l.line.credit) - BigInt(l.line.debit)),
  );
  const expenses = sum(
    n
      .filter((l) => l.account.type === 'expense')
      .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
  );
  const cash = sum(
    ledger(s)
      .filter(
        (l) =>
          l.entry.date <= f.to &&
          l.account.is_cash &&
          (!f.account || l.account.id === f.account) &&
          matchesProject(l.entry.project_id, f.project),
      )
      .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
  );
  return { income, expenses, net: income - expenses, cash };
}
export function makeReport(s: Snapshot, kind: ReportKind, f: Filters, now = new Date()): Report {
  const fmt = (n: bigint | string) => money(n, s.org.currency, s.org.precision);
  const all = ledger(s).filter((l) => matchesProject(l.entry.project_id, f.project)),
    filtered = all.filter(
      (l) => l.entry.date >= f.from && l.entry.date <= f.to && dimensions(l, f),
    );
  const n = nominal(s, f.basis).filter(
    (l) => l.entry.date >= f.from && l.entry.date <= f.to && dimensions(l, f),
  );
  const r: Report = {
    title: reportNames[kind],
    business: s.org.name,
    currency: s.org.currency,
    period: `${f.from} to ${f.to}`,
    basis: f.basis,
    generated: now.toISOString(),
    filters: Object.entries(f)
      .filter(([, v]) => v)
      .map(
        ([k, v]) =>
          `${k}: ${k === 'project' ? (v === 'general' ? 'General / business-wide' : projectName(s.projects, v)) : k === 'account' ? (s.accounts.find((a) => a.id === v)?.name ?? v) : k === 'staff' ? (s.staff.find((a) => a.id === v)?.name ?? v) : v}`,
      )
      .join(' · '),
    columns: [],
    rows: [],
    totals: [],
    note: '',
  };
  const groups = (
    lines: RecordLine[],
    key: (l: RecordLine) => string,
    amount: (l: RecordLine) => bigint,
  ) => {
    const m = new Map<string, bigint>();
    for (const l of lines) m.set(key(l), (m.get(key(l)) ?? 0n) + amount(l));
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  };
  if (kind === 'expenses') {
    const expenses = n.filter((l) => l.account.type === 'expense');
    const value = (l: RecordLine) => BigInt(l.line.debit) - BigInt(l.line.credit);
    r.columns = ['Group', 'Name', 'Amount'];
    for (const [label, key] of [
      ['Account', (l: RecordLine) => l.account.name],
      [
        'Payee',
        (l: RecordLine) =>
          l.tx?.kind === 'staff_payment' ? 'Staff payments' : l.tx?.payee || 'Not specified',
      ],
      ['Payment method', (l: RecordLine) => l.tx?.payment_method || 'Restricted source'],
    ] as const)
      for (const [name, amount] of groups(expenses, key, value))
        r.rows.push([label, name, fmt(amount)]);
    const previous = new Date(`${f.from.slice(0, 7)}-01T12:00:00Z`);
    previous.setUTCMonth(previous.getUTCMonth() - 1);
    const prev = monthRange(previous.toISOString().slice(0, 10));
    const p = totals(s, { ...f, ...prev }).expenses;
    const current = sum(expenses.map(value));
    r.totals = [
      ['Expense total', fmt(current)],
      ['Previous full month', fmt(p)],
      ['Change vs previous full month', fmt(current - p)],
    ];
    r.note =
      'Grouping sections each describe the same total; do not add sections together. The comparison uses the entire preceding calendar month.';
  } else if (kind === 'profit-loss') {
    r.columns = ['Type', 'Account', 'Amount'];
    r.rows = groups(
      n,
      (l) => `${l.account.type}|${l.account.code} · ${l.account.name}`,
      (l) =>
        l.account.type === 'income'
          ? BigInt(l.line.credit) - BigInt(l.line.debit)
          : BigInt(l.line.debit) - BigInt(l.line.credit),
    ).map(([key, v]) => [...key.split('|'), fmt(v)]);
    const t = totals(s, f);
    r.totals = [
      ['Income', fmt(t.income)],
      ['Expenses', fmt(t.expenses)],
      ['Net result', fmt(t.net)],
    ];
    r.note =
      f.basis === 'cash'
        ? 'Cash recognition: unpaid bills excluded; full bill settlements use their original expense accounts. Capital purchases and owner movements are excluded. Staff deductions held as liabilities are excluded until separately recorded as paid.'
        : 'Income and expenses are recognized on their journal dates.';
  } else if (kind === 'balance-sheet' || kind === 'trial-balance') {
    r.period = `As of ${f.to}`;
    r.basis = 'accrual ledger';
    r.note =
      'As-of balances include all prior posted entries and dated reversals. Profit is carried into equity in this report; no automatic year-end journal is posted.';
    const lines = all.filter(
      (l) => l.entry.date <= f.to && dimensions(l, { ...f, from: '0001-01-01' }),
    );
    const balances = groups(
      lines,
      (l) => l.account.id,
      (l) => BigInt(l.line.debit) - BigInt(l.line.credit),
    );
    if (kind === 'trial-balance') {
      r.columns = ['Code', 'Account', 'Debit', 'Credit'];
      let debits = 0n,
        credits = 0n;
      r.rows = balances.map(([id, v]) => {
        const a = s.accounts.find((a) => a.id === id)!;
        if (v > 0n) debits += v;
        else credits -= v;
        return [a.code, a.name, fmt(v > 0n ? v : 0n), fmt(v < 0n ? -v : 0n)];
      });
      r.totals = [
        ['Debits', fmt(debits)],
        ['Credits', fmt(credits)],
        ['Difference', fmt(debits - credits)],
      ];
    } else {
      r.columns = ['Group', 'Account', 'Balance'];
      let assets = 0n,
        liabilities = 0n,
        equity = 0n,
        earnings = 0n;
      for (const [id, v] of balances) {
        const a = s.accounts.find((a) => a.id === id)!;
        if (a.type === 'income' || a.type === 'expense') {
          earnings -= v;
          continue;
        }
        if (a.type === 'asset') assets += v;
        else if (a.type === 'liability') liabilities -= v;
        else equity -= v;
        r.rows.push([a.type, a.name, fmt(a.type === 'asset' ? v : -v)]);
      }
      r.rows.push(['equity', 'Accumulated earnings', fmt(earnings)]);
      r.totals = [
        ['Assets', fmt(assets)],
        ['Liabilities', fmt(liabilities)],
        ['Equity including earnings', fmt(equity + earnings)],
        ['Balance check', fmt(assets - liabilities - equity - earnings)],
      ];
    }
  } else if (kind === 'cash-movement') {
    r.basis = 'cash movement';
    r.columns = ['Account', 'Opening', 'Receipts', 'Payments', 'Closing'];
    for (const a of s.accounts.filter((a) => a.is_cash && (!f.account || a.id === f.account))) {
      const opening = sum(
        all
          .filter((l) => l.account.id === a.id && l.entry.date < f.from)
          .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
      );
      const current = filtered.filter((l) => l.account.id === a.id);
      const debit = sum(current.map((l) => l.line.debit)),
        credit = sum(current.map((l) => l.line.credit));
      r.rows.push([a.name, fmt(opening), fmt(debit), fmt(credit), fmt(opening + debit - credit)]);
    }
    r.note =
      'Cash/bank movement report, not a standards-based cash flow statement. Transfers appear in both receipts and payments.';
  } else if (['general-ledger', 'journals', 'expense-detail'].includes(kind)) {
    const rows =
      kind === 'expense-detail' ? n.filter((l) => l.account.type === 'expense') : filtered;
    r.columns = ['Date', 'Entry / source', 'Account', 'Description', 'Debit', 'Credit'];
    r.sourceIds = rows.map((l) => (l.tx ? l.entry.transaction_id : ''));
    r.rows = rows.map((l) => [
      l.entry.date,
      l.entry.id.slice(0, 8),
      `${l.account.code} ${l.account.name}`,
      l.tx?.kind === 'staff_payment'
        ? 'Staff payment'
        : l.tx?.payee
          ? `${l.tx.payee} · ${l.entry.description}`
          : l.entry.description,
      fmt(l.line.debit),
      fmt(l.line.credit),
    ]);
    r.totals = [
      ['Debit', fmt(sum(rows.map((l) => l.line.debit)))],
      ['Credit', fmt(sum(rows.map((l) => l.line.credit)))],
    ];
  } else if (kind === 'staff') {
    if (!s.membership.payroll_access && !['owner', 'admin'].includes(s.membership.role))
      throw new Error('Staff payment access required.');
    r.columns = [
      'Pay date',
      'Staff',
      'Period',
      'Gross',
      'Additions',
      'Reimbursements',
      'Deductions',
      'Employer',
      'Net paid',
    ];
    const payments = s.payroll.flatMap((p) => {
      const tx = s.transactions.find((t) => t.id === p.transaction_id);
      if (!tx) return [];
      return s.entries
        .filter(
          (e) =>
            e.transaction_id === tx.id &&
            matchesProject(e.project_id, f.project) &&
            e.date >= f.from &&
            e.date <= f.to &&
            (!f.staff || p.staff_id === f.staff) &&
            (!f.method || tx.payment_method === f.method) &&
            (!f.account ||
              tx.payment_account_id === f.account ||
              p.expense_account_id === f.account),
        )
        .map((e) => ({ p, tx, e }));
    });
    r.rows = payments.map(({ p, e }) => [
      e.date,
      (s.staff.find((x) => x.id === p.staff_id)?.name ?? 'Staff') +
        (e.reversal_of ? ' (reversal)' : ''),
      `${p.period_start}–${p.period_end}`,
      ...[p.gross, p.additions, p.reimbursements, p.deductions, p.employer, p.net].map((v) =>
        fmt(BigInt(v) * (e.reversal_of ? -1n : 1n)),
      ),
    ]);
    r.totals = [
      [
        'Net paid',
        fmt(sum(payments.map(({ p, e }) => BigInt(p.net) * (e.reversal_of ? -1n : 1n)))),
      ],
    ];
    r.note =
      'Payment register only. Net = gross + additions + reimbursements − deductions. Employer contributions increase expense and liability, not net pay. No statutory calculations or filing.';
  } else if (kind === 'payables') {
    r.columns = ['Vendor', 'Reference', 'Due date', 'Days overdue', 'Outstanding'];
    const active = (id: string) => {
      const entries = s.entries.filter((e) => e.transaction_id === id && e.date <= f.to);
      return entries.some((e) => !e.reversal_of) && !entries.some((e) => e.reversal_of);
    };
    const bills = s.transactions.filter(
      (t) =>
        t.kind === 'bill' &&
        matchesProject(t.project_id, f.project) &&
        t.date <= f.to &&
        active(t.id) &&
        (!f.account || t.payment_account_id === f.account) &&
        !s.transactions.some(
          (p) => p.related_id === t.id && p.kind === 'bill_payment' && active(p.id),
        ) &&
        (!f.payee || t.payee === f.payee),
    );
    r.rows = bills.map((t) => [
      t.payee,
      t.reference,
      t.due_date ?? 'Not set',
      t.due_date
        ? String(Math.max(0, Math.floor((Date.parse(f.to) - Date.parse(t.due_date)) / 86400000)))
        : '—',
      fmt(t.amount),
    ]);
    r.totals = [['Outstanding bills', fmt(sum(bills.map((t) => t.amount)))]];
    r.note =
      'As-of aging, including reversals through this date. Full bill settlement only; partial payment allocation is not enabled.';
  } else {
    r.basis = 'cash movement';
    r.columns = ['Date', 'Account', 'Description', 'Statement amount', 'State'];
    const bank = s.bank.filter(
      (b) =>
        b.date >= f.from &&
        b.date <= f.to &&
        (!f.account || b.account_id === f.account) &&
        (!f.project ||
          s.reconciliations.some(
            (r) => r.bank_line_id === b.id && all.some((l) => l.line.id === r.journal_line_id),
          )),
    );
    const matched = new Set(s.reconciliations.map((x) => x.bank_line_id));
    r.rows = bank.map((b) => [
      b.date,
      s.accounts.find((a) => a.id === b.account_id)?.name ?? '',
      b.description,
      fmt(b.amount),
      matched.has(b.id) ? 'Matched' : 'Unreconciled',
    ]);
    const statement = sum(bank.map((b) => b.amount)),
      cash = sum(
        filtered
          .filter((l) => l.account.is_cash)
          .map((l) => BigInt(l.line.debit) - BigInt(l.line.credit)),
      );
    const linked = new Set(s.reconciliations.map((x) => x.journal_line_id));
    const reversedEntries = new Set(
      s.entries.flatMap((e) => (e.reversal_of ? [e.reversal_of] : [])),
    );
    for (const l of filtered.filter(
      (l) =>
        l.account.is_cash &&
        !linked.has(l.line.id) &&
        !l.entry.reversal_of &&
        !reversedEntries.has(l.entry.id),
    ))
      r.rows.push([
        l.entry.date,
        l.account.name,
        `Ledger: ${l.entry.description}`,
        fmt(BigInt(l.line.debit) - BigInt(l.line.credit)),
        'Unmatched ledger',
      ]);
    r.totals = [
      ['Imported statement movement', fmt(statement)],
      ['Ledger cash movement', fmt(cash)],
      ['Movement difference', fmt(statement - cash)],
      ['Unmatched statement lines', String(bank.filter((b) => !matched.has(b.id)).length)],
    ];
    r.note =
      'Compares movements for the selected dates, not a certified closing bank balance. Missing statement rows and timing differences remain visible. Match states are current.';
  }
  if (['balance-sheet', 'trial-balance', 'payables'].includes(kind))
    r.filters = `As of: ${f.to}${f.account ? ' · Account: ' + (s.accounts.find((a) => a.id === f.account)?.name ?? f.account) : ''}`;
  if (f.project) {
    const projectLabel =
      f.project === 'general' ? 'General / business-wide' : projectName(s.projects, f.project);
    if (!r.filters.includes('project:')) r.filters += ` · Project: ${projectLabel}`;
    r.note +=
      ' Project figures are allocations within the shared business ledger; cash figures are not a separate bank account balance.';
    if (kind === 'reconciliation')
      r.note +=
        ' Only matched statement lines can be attributed to a project. Review unassigned statement lines in the business-wide reconciliation.';
  }
  if (!r.rows.length) r.note = `No posted records match this selection. ${r.note}`;
  return r;
}
export function chartData(s: Snapshot, f: Filters) {
  const category = new Map<string, bigint>();
  for (const l of nominal(s, f.basis).filter(
    (l) =>
      l.account.type === 'expense' &&
      l.entry.date >= f.from &&
      l.entry.date <= f.to &&
      dimensions(l, f),
  ))
    category.set(
      l.account.name,
      (category.get(l.account.name) ?? 0n) + BigInt(l.line.debit) - BigInt(l.line.credit),
    );
  const months = [];
  const cursor = new Date(`${f.from.slice(0, 7)}-01T12:00:00Z`);
  const end = f.to.slice(0, 7);
  while (cursor.toISOString().slice(0, 7) <= end && months.length < 120) {
    const range = monthRange(cursor.toISOString().slice(0, 10));
    const t = totals(s, {
      ...f,
      from: range.from < f.from ? f.from : range.from,
      to: range.to > f.to ? f.to : range.to,
    });
    months.push({
      month: range.from.slice(0, 7),
      income: String(t.income),
      expenses: String(t.expenses),
      cash: String(t.cash),
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return {
    categories: [...category].map(([name, value]) => ({ name, value: String(value) })),
    months,
  };
}
export function csv(report: Report) {
  const safe = (v: string) => `"${(/^[=+@\-\t\r]/.test(v) ? "'" : '') + v.replaceAll('"', '""')}"`;
  return (
    '\uFEFF' +
    [
      [report.title],
      [report.business, report.period, report.currency, report.basis],
      [report.generated],
      [report.filters],
      [],
      report.columns,
      ...report.rows,
      [],
      ...report.totals,
      [report.note],
    ]
      .map((row) => row.map(safe).join(','))
      .join('\r\n')
  );
}
