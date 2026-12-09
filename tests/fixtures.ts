import type { Snapshot, Account, Transaction, Kind } from '@/lib/domain/types';
export function fixture(): Snapshot {
  const org = '00000000-0000-4000-8000-000000000001';
  const account = (
    code: string,
    name: string,
    type: Account['type'],
    is_cash = false,
  ): Account => ({ id: code, org_id: org, code, name, type, is_cash, active: true });
  const s: Snapshot = {
    org: {
      id: org,
      name: 'Fixture business',
      country: 'Malaysia',
      currency: 'MYR',
      precision: 2,
      timezone: 'Asia/Kuala_Lumpur',
      basis: 'cash',
      legal_setup: '',
      tax_setup: '',
      confirmed: true,
      retention_months: null,
      created_at: '',
    },
    membership: {
      id: 'member',
      org_id: org,
      user_id: 'owner',
      role: 'owner',
      payroll_access: true,
    },
    accounts: [
      account('cash', 'Bank', 'asset', true),
      account('equipment', 'Equipment', 'asset'),
      account('payable', 'Payables', 'liability'),
      account('wages-liability', 'Deductions', 'liability'),
      account('sales', 'Sales', 'income'),
      account('supplies', 'Supplies', 'expense'),
      account('wages', 'Wages', 'expense'),
    ],
    contacts: [],
    staff: [],
    projects: [],
    quotations: [],
    quotation_files: [],
    transactions: [],
    splits: [],
    payroll: [],
    entries: [],
    lines: [],
    attachments: [],
    bank: [],
    reconciliations: [],
    periods: [],
    audit: [],
  };
  function add(
    id: string,
    kind: Kind,
    date: string,
    amount: string,
    lines: [string, string, string][],
    related_id: string | null = null,
    reversal_of: string | null = null,
  ) {
    if (!reversal_of)
      s.transactions.push({
        id,
        org_id: org,
        kind,
        date,
        description: id,
        payee: 'Supplier',
        contact_id: null,
        staff_id: null,
        payment_account_id: 'cash',
        payment_method: 'bank_transfer',
        reference: id,
        currency: 'MYR',
        amount,
        tax_amount: '0',
        tax_code: '',
        tax_rate: '',
        notes: '',
        tags: '',
        status: 'posted',
        created_by: 'owner',
        created_at: '',
        version: 2,
        related_id,
        due_date: '2026-11-01',
      } as Transaction);
    const tid = reversal_of ?? id;
    s.entries.push({
      id,
      org_id: org,
      transaction_id: tid,
      project_id: null,
      date,
      description: id,
      reversal_of,
      created_at: '',
    });
    for (const [a, d, c] of lines)
      s.lines.push({
        id: `${id}-${s.lines.length}`,
        org_id: org,
        entry_id: id,
        account_id: a,
        debit: d,
        credit: c,
      });
  }
  add('income', 'income', '2026-10-01', '100000', [
    ['cash', '100000', '0'],
    ['sales', '0', '100000'],
  ]);
  add('expense', 'expense', '2026-10-01', '10000', [
    ['supplies', '10000', '0'],
    ['cash', '0', '10000'],
  ]);
  add('capital', 'expense', '2026-10-02', '20000', [
    ['equipment', '20000', '0'],
    ['cash', '0', '20000'],
  ]);
  add('staff', 'staff_payment', '2026-10-03', '9000', [
    ['wages', '10000', '0'],
    ['wages-liability', '0', '1000'],
    ['cash', '0', '9000'],
  ]);
  add('bill', 'bill', '2026-10-20', '15000', [
    ['supplies', '15000', '0'],
    ['payable', '0', '15000'],
  ]);
  add(
    'settlement',
    'bill_payment',
    '2026-11-10',
    '15000',
    [
      ['payable', '15000', '0'],
      ['cash', '0', '15000'],
    ],
    'bill',
  );
  add(
    'reversal',
    'expense',
    '2026-11-02',
    '10000',
    [
      ['supplies', '0', '10000'],
      ['cash', '10000', '0'],
    ],
    null,
    'expense',
  );
  s.transactions.find((t) => t.id === 'expense')!.status = 'reversed';
  add('refund', 'refund', '2026-11-03', '2000', [
    ['cash', '2000', '0'],
    ['supplies', '0', '2000'],
  ]);
  return s;
}
