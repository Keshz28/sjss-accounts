// Application schema contract; keep aligned with migrations. Monetary values are normalized to strings at the server boundary.
import type {
  Organization,
  Membership,
  Account,
  Contact,
  Staff,
  Project,
  Transaction,
  Split,
  Payroll,
  JournalEntry,
  JournalLine,
  Attachment,
  BankLine,
  Reconciliation,
  Period,
  Audit,
} from '@/lib/domain/types';
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
type Table<T> = {
  Row: { [K in keyof T]: T[K] };
  Insert: { [K in keyof T]?: T[K] };
  Update: { [K in keyof T]?: T[K] };
  Relationships: [];
};
export type Database = {
  public: {
    Tables: {
      organizations: Table<Organization>;
      memberships: Table<Membership>;
      accounts: Table<Account>;
      contacts: Table<Contact>;
      staff: Table<Staff>;
      projects: Table<Project>;
      transactions: Table<Transaction>;
      transaction_splits: Table<Split>;
      payroll: Table<Payroll>;
      journal_entries: Table<JournalEntry>;
      journal_lines: Table<JournalLine>;
      attachments: Table<Attachment>;
      bank_statement_lines: Table<BankLine>;
      reconciliations: Table<Reconciliation>;
      periods: Table<Period>;
      audit_events: Table<Audit>;
    };
    Views: Record<string, never>;
    Functions: {
      accounting_command: {
        Args: { org_id: string | null; action: string; payload: Json };
        Returns: Json;
      };
      business_snapshot: { Args: { org_id: string }; Returns: Json };
      create_staff_member: { Args: { org_id: string; payload: Json }; Returns: Json };
      save_transaction_draft: { Args: { org_id: string; payload: Json }; Returns: Json };
      project_command: { Args: { org_id: string; action: string; payload: Json }; Returns: Json };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
