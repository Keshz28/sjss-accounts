import { today } from '@/lib/domain/validation';
import type { Snapshot } from '@/lib/domain/types';
export function transactionFormData(s: Snapshot, id?: string) {
  return {
    defaultDate: today(s.org.timezone),
    org: s.org,
    membership: s.membership,
    accounts: s.accounts,
    contacts: s.contacts,
    staff: s.staff,
    projects: s.projects,
    transactions: s.transactions.filter((t) => ['bill', 'bill_payment'].includes(t.kind)),
    splits: s.splits
      .filter((x) => x.transaction_id === id)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    payroll: s.payroll.filter((x) => x.transaction_id === id),
  };
}
export type TransactionFormData = ReturnType<typeof transactionFormData>;
