import { describe, it, expect } from 'vitest';
import { fixture } from './fixtures';
import { totals, makeReport, chartData, csv } from '@/lib/domain/reports';
import { selectedProject, quotationSummary } from '@/lib/domain/projects';
import { removeDeleted } from '@/lib/domain/deleted';
const a = '00000000-0000-4000-8000-000000000010',
  b = '00000000-0000-4000-8000-000000000020';
function projectsFixture() {
  const s = fixture();
  s.projects = [
    {
      id: a,
      org_id: s.org.id,
      name: 'Project A',
      description: '',
      status: 'active',
      created_at: '',
    },
    {
      id: b,
      org_id: s.org.id,
      name: 'Project B',
      description: '',
      status: 'active',
      created_at: '',
    },
  ];
  for (const tx of s.transactions)
    tx.project_id = ['income', 'expense', 'bill', 'settlement'].includes(tx.id)
      ? a
      : ['capital', 'staff'].includes(tx.id)
        ? b
        : null;
  for (const entry of s.entries)
    entry.project_id =
      s.transactions.find((tx) => tx.id === entry.transaction_id)?.project_id ?? null;
  return s;
}
const october = { from: '2026-10-01', to: '2026-10-31', basis: 'cash' as const };
describe('project reports and allocation', () => {
  it('separates concurrent projects and reconciles their sum with whole-business totals', () => {
    const s = projectsFixture();
    expect(totals(s, { ...october, project: a })).toEqual({
      income: 100000n,
      expenses: 10000n,
      net: 90000n,
      cash: 90000n,
    });
    expect(totals(s, { ...october, project: b })).toEqual({
      income: 0n,
      expenses: 9000n,
      net: -9000n,
      cash: -29000n,
    });
    const combined = totals(s, october);
    for (const key of ['income', 'expenses', 'net', 'cash'] as const)
      expect(
        [a, b, 'general'].reduce((n, project) => n + totals(s, { ...october, project })[key], 0n),
      ).toBe(combined[key]);
  });
  it('keeps reversals and bill settlements in their original project on the correct dates', () => {
    const s = projectsFixture();
    expect(
      totals(s, { from: '2026-11-01', to: '2026-11-30', basis: 'cash', project: a }).expenses,
    ).toBe(5000n);
    expect(
      totals(s, { from: '2026-11-01', to: '2026-11-30', basis: 'cash', project: 'general' })
        .expenses,
    ).toBe(-2000n);
    expect(makeReport(s, 'payables', { ...october, project: a }).totals[0][1]).toBe('MYR 150.00');
    expect(makeReport(s, 'payables', { ...october, project: b }).totals[0][1]).toBe('MYR 0.00');
  });
  it('uses the same project selection in expense reports, chart values and export metadata', () => {
    const s = projectsFixture(),
      f = { ...october, project: a };
    const report = makeReport(s, 'expenses', f);
    expect(report.totals[0][1]).toBe('MYR 100.00');
    expect(chartData(s, f).months[0].expenses).toBe('10000');
    expect(report.filters).toContain('Project A');
    expect(csv(report)).toContain('Project A');
    expect(report.rows.some((row) => row.includes('Wages'))).toBe(false);
  });
  it('keeps each project trial balance and allocated balance sheet balanced', () => {
    for (const project of [a, b, 'general'])
      for (const kind of ['trial-balance', 'balance-sheet'] as const)
        expect(
          makeReport(projectsFixture(), kind, { ...october, project }).totals.at(-1)?.[1],
        ).toBe('MYR 0.00');
  });
  it('does not lose restricted staff-payment allocations when source details are hidden', () => {
    const s = projectsFixture();
    s.membership.role = 'bookkeeper';
    s.membership.payroll_access = false;
    s.transactions = s.transactions.filter((tx) => tx.kind !== 'staff_payment');
    expect(totals(s, { ...october, project: b }).expenses).toBe(9000n);
  });
  it('accepts General and archived projects for reports, and rejects unknown project IDs', () => {
    const s = projectsFixture();
    s.projects[0].status = 'archived';
    expect(selectedProject(a, s.projects)).toBe(a);
    expect(selectedProject('general', s.projects)).toBe('general');
    expect(() => selectedProject(crypto.randomUUID(), s.projects)).toThrow('this business');
  });
});

it('restricts staff summaries to the selected project without losing the register breakdown', () => {
  const s = projectsFixture();
  s.staff = [
    {
      id: 'person',
      org_id: s.org.id,
      name: 'Project worker',
      staff_code: 'internal',
      description: 'Assistant',
      active: true,
    },
  ];
  s.transactions.find((tx) => tx.id === 'staff')!.staff_id = 'person';
  s.payroll = [
    {
      id: 'payroll',
      org_id: s.org.id,
      transaction_id: 'staff',
      staff_id: 'person',
      period_start: '2026-10-01',
      period_end: '2026-10-03',
      gross: '10000',
      additions: '0',
      reimbursements: '0',
      deductions: '1000',
      employer: '0',
      net: '9000',
      expense_account_id: 'wages',
      liability_account_id: 'wages-liability',
      statutory_note: '',
    },
  ];
  expect(makeReport(s, 'staff', { ...october, project: b }).totals[0][1]).toBe('MYR 90.00');
  expect(makeReport(s, 'staff', { ...october, project: a }).rows).toHaveLength(0);
});
it('attributes shared bank statement lines to a project only through matching ledger entries', () => {
  const s = projectsFixture();
  const base = {
    org_id: s.org.id,
    account_id: 'cash',
    date: '2026-10-01',
    reference: '',
    fingerprint: '',
    created_at: '',
  };
  s.bank = [
    { ...base, id: 'bank-a', description: 'A deposit', amount: '100000' },
    { ...base, id: 'bank-b', description: 'B staff payment', amount: '-9000' },
    { ...base, id: 'unknown', description: 'Unassigned bank line', amount: '500' },
  ];
  s.reconciliations = [
    {
      id: 'r-a',
      org_id: s.org.id,
      bank_line_id: 'bank-a',
      journal_line_id: s.lines.find(
        (line) => line.entry_id === 'income' && line.account_id === 'cash',
      )!.id,
      created_at: '',
    },
    {
      id: 'r-b',
      org_id: s.org.id,
      bank_line_id: 'bank-b',
      journal_line_id: s.lines.find(
        (line) => line.entry_id === 'staff' && line.account_id === 'cash',
      )!.id,
      created_at: '',
    },
  ];
  const report = makeReport(s, 'reconciliation', { ...october, project: a });
  expect(report.rows.some((row) => row.includes('A deposit'))).toBe(true);
  expect(
    report.rows.some(
      (row) => row.includes('B staff payment') || row.includes('Unassigned bank line'),
    ),
  ).toBe(false);
  expect(report.note).toContain('Only matched statement lines');
});

describe('quoted price and customer balance', () => {
  function quoted(...amounts: string[]) {
    const s = projectsFixture();
    s.quotations = amounts.map((amount, i) => ({
      id: `q${i}`,
      org_id: s.org.id,
      project_id: a,
      date: '2026-10-01',
      reference: '',
      description: '',
      amount,
      created_at: '',
    }));
    return s;
  }
  it('adds every quotation together and deducts what the customer paid', () => {
    // Project A has one posted customer payment of 1,000.00 (100000 minor units).
    const s = quoted('500000', '150000', '25050');
    const q = quotationSummary(s, a);
    expect(q.quoted).toBe(675050n);
    expect(q.paid).toBe(100000n);
    expect(q.balance).toBe(575050n);
    // Quotations for other projects never mix in.
    expect(quotationSummary(s, b)).toMatchObject({ quoted: 0n, paid: 0n, balance: 0n });
  });
  it('ignores expenses and reversed payments, and counts customer refunds against the payment', () => {
    const s = quoted('500000');
    const entry = s.entries.find((e) => e.transaction_id === 'income')!;
    // A reversal of the payment (as happens when an entry is edited) cancels it out.
    s.entries.push({ ...entry, id: 'rev', reversal_of: entry.id });
    for (const l of s.lines.filter((l) => l.entry_id === entry.id))
      s.lines.push({ ...l, id: `rev-${l.id}`, entry_id: 'rev', debit: l.credit, credit: l.debit });
    expect(quotationSummary(s, a)).toMatchObject({ paid: 0n, balance: 500000n });
    // A partial customer refund (credit note) reduces what was paid.
    const t = quoted('500000');
    const e = t.entries.find((x) => x.transaction_id === 'income')!;
    t.entries.push({ ...e, id: 'cn' });
    t.lines.push(
      {
        ...t.lines[0],
        id: 'cn-1',
        entry_id: 'cn',
        account_id: 'sales',
        debit: '20000',
        credit: '0',
      },
      {
        ...t.lines[0],
        id: 'cn-2',
        entry_id: 'cn',
        account_id: 'cash',
        debit: '0',
        credit: '20000',
      },
    );
    expect(quotationSummary(t, a)).toMatchObject({ paid: 80000n, balance: 420000n });
  });
  it('shows an overpayment as a negative balance', () => {
    expect(quotationSummary(quoted('60000'), a).balance).toBe(-40000n);
  });
});

describe('deleted entries', () => {
  it('leave every total exactly as if they had never been entered', () => {
    const before = projectsFixture();
    const range = { from: '2026-01-01', to: '2026-12-31', basis: 'cash' as const };
    const expected = {
      all: totals(before, range),
      a: totals(before, { ...range, project: a }),
      b: totals(before, { ...range, project: b }),
    };
    // A mistaken RM 500 income entered under project B, posted, then deleted: the database
    // reverses it on the same date and marks it deleted.
    const s = projectsFixture();
    const income = s.transactions.find((t) => t.id === 'income')!;
    const entry = s.entries.find((e) => e.transaction_id === 'income')!;
    s.transactions.push({
      ...income,
      id: 'mistake',
      project_id: b,
      amount: '50000',
      status: 'reversed',
      deleted_at: '2026-12-07T00:00:00Z',
    });
    s.entries.push(
      { ...entry, id: 'm1', transaction_id: 'mistake', project_id: b },
      { ...entry, id: 'm2', transaction_id: 'mistake', project_id: b, reversal_of: 'm1' },
    );
    s.lines.push(
      { ...s.lines[0], id: 'm1a', entry_id: 'm1', account_id: 'cash', debit: '50000', credit: '0' },
      {
        ...s.lines[0],
        id: 'm1b',
        entry_id: 'm1',
        account_id: 'sales',
        debit: '0',
        credit: '50000',
      },
      { ...s.lines[0], id: 'm2a', entry_id: 'm2', account_id: 'cash', debit: '0', credit: '50000' },
      {
        ...s.lines[0],
        id: 'm2b',
        entry_id: 'm2',
        account_id: 'sales',
        debit: '50000',
        credit: '0',
      },
    );
    const clean = removeDeleted(s);
    expect(totals(clean, range)).toEqual(expected.all);
    expect(totals(clean, { ...range, project: a })).toEqual(expected.a);
    expect(totals(clean, { ...range, project: b })).toEqual(expected.b);
    // Gone from lists and the ledger, but kept aside for its own page.
    expect(clean.transactions.some((t) => t.id === 'mistake')).toBe(false);
    expect(clean.lines.some((l) => l.entry_id === 'm1' || l.entry_id === 'm2')).toBe(false);
    expect(clean.deleted?.transactions.map((t) => t.id)).toEqual(['mistake']);
    expect(clean.deleted?.lines).toHaveLength(4);
    // Nothing else was touched.
    expect(clean.transactions).toHaveLength(before.transactions.length);
    expect(clean.lines).toHaveLength(before.lines.length);
  });
  it('removes deleted drafts from lists too', () => {
    const s = projectsFixture();
    s.transactions[0] = { ...s.transactions[0], status: 'draft', deleted_at: '2026-12-07' };
    const clean = removeDeleted(s);
    expect(clean.transactions.some((t) => t.id === s.transactions[0].id)).toBe(false);
  });
});
