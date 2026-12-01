import { describe, it, expect } from 'vitest';
import { minor, decimal, money, roundRatio } from '@/lib/domain/money';
import {
  assertBalanced,
  reverseLines,
  payrollNet,
  prepareTransaction,
  accountFitsKind,
} from '@/lib/domain/accounting';
import { today, dateSchema, monthRange, type TransactionInput } from '@/lib/domain/validation';
import type { Account } from '@/lib/domain/types';
const accountId = '00000000-0000-4000-8000-000000000001',
  cashId = '00000000-0000-4000-8000-000000000002';
const accounts: Account[] = [
  {
    id: accountId,
    org_id: 'org',
    code: '5000',
    name: 'Supplies',
    type: 'expense',
    is_cash: false,
    active: true,
  },
  {
    id: cashId,
    org_id: 'org',
    code: '1000',
    name: 'Cash',
    type: 'asset',
    is_cash: true,
    active: true,
  },
];
const input: TransactionInput = {
  id: crypto.randomUUID(),
  version: 0,
  kind: 'expense',
  date: '2026-11-03',
  description: 'Paper',
  payee: 'Supplier',
  payment_account_id: cashId,
  payment_method: 'cash',
  reference: 'R1',
  tax_amount: '0',
  tax_code: '',
  tax_rate: '',
  notes: '',
  tags: '',
  splits: [
    { account_id: accountId, amount: '0.10', side: 'debit' },
    { account_id: accountId, amount: '0.20', side: 'debit' },
  ],
  payroll: null,
};
describe('exact money and posting domain', () => {
  it('adds 0.10 and 0.20 exactly', () => {
    expect(minor('0.10') + minor('0.20')).toBe(30n);
    expect(decimal(30n)).toBe('0.30');
    expect(money(-12345n)).toBe('MYR -123.45');
  });
  it('supports configured precision without silently rounding', () => {
    expect(minor('15', 0)).toBe(15n);
    expect(minor('12.345', 3)).toBe(12345n);
    expect(() => minor('12.345', 2)).toThrow('decimal');
    expect(roundRatio(101n, 5n, 10n)).toBe(51n);
  });
  it.each(['-1', 'NaN', 'Infinity', '1e3', '1,000', '', '0.001', '10000000000.00'])(
    'rejects invalid or oversized money %s',
    (v) => {
      expect(() => minor(v)).toThrow();
    },
  );
  it('builds balanced splits with server-computed totals', () => {
    const p = prepareTransaction(input, accounts, 2);
    expect(p.amount).toBe('30');
    expect(p.lines).toHaveLength(3);
    expect(() => assertBalanced(p.lines)).not.toThrow();
  });
  it('rejects zero and incorrect account categories', () => {
    expect(() =>
      prepareTransaction(
        { ...input, splits: [{ account_id: accountId, amount: '0', side: 'debit' }] },
        accounts,
        2,
      ),
    ).toThrow('greater');
    expect(() => prepareTransaction({ ...input, kind: 'income' }, accounts, 2)).toThrow(
      'can’t be used for this transaction type',
    );
  });
  it('lists only accounts each transaction type accepts', () => {
    const equity = { type: 'equity', is_cash: false } as const;
    const bank = { type: 'asset', is_cash: true } as const;
    const supplies = { type: 'expense', is_cash: false } as const;
    expect(accountFitsKind('contribution', equity)).toBe(true);
    expect(accountFitsKind('contribution', supplies)).toBe(false);
    expect(accountFitsKind('contribution', bank)).toBe(false);
    expect(accountFitsKind('expense', supplies)).toBe(true);
    expect(accountFitsKind('expense', bank)).toBe(false);
    expect(accountFitsKind('transfer', bank)).toBe(true);
    expect(accountFitsKind('adjustment', bank)).toBe(true);
  });
  it('rejects unbalanced/negative/double-sided lines and reverses exactly', () => {
    const lines = [
      { account_id: accountId, debit: '101', credit: '0' },
      { account_id: cashId, debit: '0', credit: '101' },
    ];
    expect(reverseLines(reverseLines(lines))).toEqual(lines);
    expect(() => assertBalanced([{ ...lines[0], credit: '1' }, lines[1]])).toThrow();
    expect(() => assertBalanced([{ ...lines[0], debit: '100' }, lines[1]])).toThrow('balance');
    expect(() => assertBalanced([{ ...lines[0], debit: '-101' }, lines[1]])).toThrow();
  });
  it('uses the explicit staff-payment convention', () => {
    expect(
      payrollNet({
        gross: '2000',
        additions: '100',
        reimbursements: '50',
        deductions: '220',
        employer: '260',
      }).net,
    ).toBe(193000n);
    expect(() =>
      payrollNet({
        gross: '10',
        additions: '0',
        reimbursements: '0',
        deductions: '11',
        employer: '0',
      }),
    ).toThrow();
  });
  it('validates calendar dates and business-zone midnight boundaries', () => {
    expect(dateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(dateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(today('Asia/Kuala_Lumpur', new Date('2026-10-31T16:00:00Z'))).toBe('2026-11-01');
    expect(today('Asia/Kuala_Lumpur', new Date('2026-10-31T15:59:59Z'))).toBe('2026-10-31');
    expect(monthRange('2024-02-15')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });
});
