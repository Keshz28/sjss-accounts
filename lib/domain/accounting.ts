import { minor, sum, MAX_MINOR } from './money';
import { transactionSchema, type TransactionInput } from './validation';
import type { Account } from './types';
export interface PostingLine {
  account_id: string;
  debit: string;
  credit: string;
}
export function assertBalanced(lines: PostingLine[]) {
  if (lines.length < 2) throw new Error('A journal needs at least two lines.');
  for (const l of lines) {
    if (!/^\d+$/.test(l.debit) || !/^\d+$/.test(l.credit))
      throw new Error('Journal amounts must be whole minor units.');
    const d = BigInt(l.debit),
      c = BigInt(l.credit);
    if (d < 0n || c < 0n || d > MAX_MINOR || c > MAX_MINOR || (d === 0n) === (c === 0n))
      throw new Error('Each journal line needs exactly one positive debit or credit.');
  }
  if (sum(lines.map((l) => l.debit)) !== sum(lines.map((l) => l.credit)))
    throw new Error('Debits and credits must balance.');
}
export function payrollNet(
  p: {
    gross: string;
    additions: string;
    reimbursements: string;
    deductions: string;
    employer: string;
  },
  precision = 2,
) {
  const gross = minor(p.gross, precision),
    additions = minor(p.additions, precision),
    reimbursements = minor(p.reimbursements, precision),
    deductions = minor(p.deductions, precision),
    employer = minor(p.employer, precision);
  const net = gross + additions + reimbursements - deductions;
  if (gross <= 0n || net <= 0n || net > MAX_MINOR)
    throw new Error('Gross pay and net paid must be positive; deductions cannot consume all pay.');
  return { gross, additions, reimbursements, deductions, employer, net };
}
// Which account types each transaction type may be booked to. The database enforces the
// same rule when posting; the form uses this to list only accounts that will be accepted.
const allowedTypes: Record<string, Account['type'][]> = {
  expense: ['expense', 'asset'],
  bill: ['expense', 'asset'],
  income: ['income'],
  contribution: ['equity'],
  drawing: ['equity'],
  transfer: ['asset'],
  refund: ['expense', 'asset'],
  credit_note: ['income'],
  bill_payment: ['liability'],
};
export function accountFitsKind(kind: string, a: Pick<Account, 'type' | 'is_cash'>) {
  if (kind === 'adjustment') return true;
  if (!allowedTypes[kind]?.includes(a.type)) return false;
  if (['expense', 'bill', 'refund'].includes(kind) && a.is_cash) return false;
  if (kind === 'transfer' && !a.is_cash) return false;
  return true;
}
export function prepareTransaction(raw: TransactionInput, accounts: Account[], precision: number) {
  const input = transactionSchema.parse(raw);
  const get = (id: string | null | undefined) => {
    const a = accounts.find((a) => a.id === id && a.active);
    if (!a) throw new Error('Select an active account in this business.');
    return a;
  };
  const lines: PostingLine[] = [];
  const add = (id: string, amount: bigint, side: 'debit' | 'credit') => {
    get(id);
    if (amount > 0n)
      lines.push({
        account_id: id,
        debit: side === 'debit' ? String(amount) : '0',
        credit: side === 'credit' ? String(amount) : '0',
      });
  };
  const splits = input.splits.map((s) => ({ ...s, amount: String(minor(s.amount, precision)) }));
  if (splits.some((s) => BigInt(s.amount) <= 0n))
    throw new Error('Each split amount must be greater than zero.');
  let total = sum(splits.map((s) => s.amount));
  let payroll = null;
  const pay = input.kind === 'adjustment' ? null : get(input.payment_account_id);
  if (pay && input.kind !== 'bill' && !pay.is_cash)
    throw new Error('Choose a cash or bank payment account.');
  if (pay && input.kind === 'bill' && pay.type !== 'liability')
    throw new Error('Choose a liability account for an unpaid bill.');
  if (input.kind === 'staff_payment' && input.payroll) {
    const p = payrollNet(input.payroll, precision);
    total = p.net;
    if (
      get(input.payroll.expense_account_id).type !== 'expense' ||
      get(input.payroll.liability_account_id).type !== 'liability'
    )
      throw new Error('Payroll requires an expense account and a liability account.');
    add(
      input.payroll.expense_account_id,
      p.gross + p.additions + p.reimbursements + p.employer,
      'debit',
    );
    add(input.payroll.liability_account_id, p.deductions + p.employer, 'credit');
    add(pay!.id, p.net, 'credit');
    payroll = {
      ...input.payroll,
      ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])),
    };
  } else if (input.kind === 'adjustment') {
    splits.forEach((s) => add(s.account_id, BigInt(s.amount), s.side));
    total = sum(lines.map((l) => l.debit));
  } else {
    const creditSplits = ['income', 'contribution', 'refund', 'credit_note'].includes(input.kind);
    for (const s of splits) {
      const a = get(s.account_id);
      if (!accountFitsKind(input.kind, a))
        throw new Error(
          `“${a.name}” can’t be used for this transaction type. Pick one of the accounts listed.`,
        );
      if (input.kind === 'transfer' && (!a.is_cash || a.id === pay!.id))
        throw new Error('Transfer to a different cash/bank account.');
      // A customer credit note returns cash: debit income, credit cash.
      const side = input.kind === 'credit_note' ? 'debit' : creditSplits ? 'credit' : 'debit';
      add(s.account_id, BigInt(s.amount), side);
    }
    add(pay!.id, total, creditSplits && input.kind !== 'credit_note' ? 'debit' : 'credit');
  }
  if (total <= 0n || total > MAX_MINOR)
    throw new Error('Enter a positive amount within the supported limit.');
  if (minor(input.tax_amount, precision) > total)
    throw new Error('Included tax cannot exceed the transaction total.');
  assertBalanced(lines);
  if (input.kind === 'adjustment') {
    const cash = sum(
      lines.filter((l) => get(l.account_id).is_cash).map((l) => BigInt(l.debit) - BigInt(l.credit)),
    );
    const nominal = sum(
      lines
        .filter((l) => ['income', 'expense'].includes(get(l.account_id).type))
        .map((l) => BigInt(l.debit) - BigInt(l.credit)),
    );
    if (cash !== 0n && nominal !== 0n && cash !== -nominal)
      throw new Error(
        'Separate cash income/expense adjustments from asset or liability adjustments so cash reporting is unambiguous.',
      );
  }
  return {
    ...input,
    amount: String(total),
    tax_amount: String(minor(input.tax_amount, precision)),
    splits,
    payroll,
    lines,
  };
}
export function reverseLines(lines: PostingLine[]) {
  assertBalanced(lines);
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}
