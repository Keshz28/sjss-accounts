export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type Role = 'owner' | 'admin' | 'bookkeeper' | 'staff';
export interface Organization {
  id: string;
  name: string;
  country: string;
  currency: string;
  precision: number;
  timezone: string;
  basis: 'cash' | 'accrual';
  legal_setup: string;
  tax_setup: string;
  confirmed: boolean;
  retention_months: number | null;
  created_at: string;
}
export interface Membership {
  id: string;
  org_id: string;
  user_id: string;
  role: Role;
  payroll_access: boolean;
}
export interface Account {
  id: string;
  org_id: string;
  code: string;
  name: string;
  type: AccountType;
  is_cash: boolean;
  active: boolean;
}
export interface Contact {
  id: string;
  org_id: string;
  name: string;
  kind: 'vendor' | 'customer' | 'other';
}
export interface Staff {
  id: string;
  org_id: string;
  name: string;
  staff_code: string;
  description: string;
  active: boolean;
}
export interface Project {
  id: string;
  org_id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  created_at: string;
}
/** A price agreed with the customer: the first quote, or one for work added later. */
export interface Quotation {
  id: string;
  org_id: string;
  project_id: string;
  date: string;
  reference: string;
  description: string;
  amount: string;
  created_at: string;
}
/** A quotation's document (details only; the file itself is fetched from /api/quotations). */
export interface QuotationFile {
  id: string;
  org_id: string;
  quotation_id: string;
  filename: string;
  mime: string;
  size: number;
  created_at: string;
}
export type Kind =
  | 'expense'
  | 'income'
  | 'staff_payment'
  | 'transfer'
  | 'contribution'
  | 'drawing'
  | 'refund'
  | 'credit_note'
  | 'bill'
  | 'bill_payment'
  | 'adjustment';
export interface Transaction {
  id: string;
  org_id: string;
  project_id: string | null;
  kind: Kind;
  date: string;
  description: string;
  payee: string;
  contact_id: string | null;
  staff_id: string | null;
  payment_account_id: string | null;
  payment_method: string;
  reference: string;
  currency: string;
  amount: string;
  tax_amount: string;
  tax_code: string;
  tax_rate: string;
  notes: string;
  tags: string;
  status: 'draft' | 'posted' | 'reversed';
  created_by: string;
  created_at: string;
  version: number;
  related_id: string | null;
  due_date: string | null;
  /** Set when the entry was deleted. Deleted entries are kept apart; see removeDeleted. */
  deleted_at?: string | null;
  deleted_reason?: string;
}
export interface Split {
  id: string;
  org_id: string;
  transaction_id: string;
  account_id: string;
  amount: string;
  side: 'debit' | 'credit';
  item?: string;
  position?: number;
}
export interface Payroll {
  id: string;
  org_id: string;
  transaction_id: string;
  staff_id: string;
  period_start: string;
  period_end: string;
  gross: string;
  additions: string;
  reimbursements: string;
  deductions: string;
  employer: string;
  net: string;
  expense_account_id: string;
  liability_account_id: string;
  statutory_note: string;
}
export interface JournalEntry {
  id: string;
  org_id: string;
  project_id: string | null;
  transaction_id: string;
  date: string;
  description: string;
  reversal_of: string | null;
  created_at: string;
}
export interface JournalLine {
  id: string;
  org_id: string;
  entry_id: string;
  account_id: string;
  debit: string;
  credit: string;
}
export interface Attachment {
  id: string;
  org_id: string;
  transaction_id: string;
  path: string;
  filename: string;
  mime: string;
  size: number;
  created_at: string;
}
export interface BankLine {
  id: string;
  org_id: string;
  account_id: string;
  date: string;
  description: string;
  reference: string;
  amount: string;
  fingerprint: string;
  created_at: string;
}
export interface Reconciliation {
  id: string;
  org_id: string;
  bank_line_id: string;
  journal_line_id: string;
  created_at: string;
}
export interface Period {
  id: string;
  org_id: string;
  month: string;
  closed: boolean;
  reason: string;
}
export interface Audit {
  id: string;
  org_id: string;
  actor: string;
  action: string;
  record_id: string;
  before_value: unknown;
  after_value: unknown;
  created_at: string;
}
export interface Snapshot {
  org: Organization;
  membership: Membership;
  accounts: Account[];
  contacts: Contact[];
  staff: Staff[];
  projects: Project[];
  quotations: Quotation[];
  quotation_files: QuotationFile[];
  transactions: Transaction[];
  splits: Split[];
  payroll: Payroll[];
  entries: JournalEntry[];
  lines: JournalLine[];
  attachments: Attachment[];
  bank: BankLine[];
  reconciliations: Reconciliation[];
  periods: Period[];
  audit: Audit[];
  /** Deleted entries with their (cancelled-out) journals, for their own page and the audit view. */
  deleted?: { transactions: Transaction[]; entries: JournalEntry[]; lines: JournalLine[] };
}

/** Any JSON value returned by a database command. */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
