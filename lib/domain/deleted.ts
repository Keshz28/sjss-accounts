import type { Snapshot } from './types';
/**
 * Takes deleted entries, and their journals, out of the books before anything is shown or
 * summed. A deleted posted entry was already cancelled by an opposite journal on its own date,
 * so its two journals add up to zero; removing both changes no total, while keeping it out of
 * every list, report, chart and project page. Splits, payroll and receipts stay available for
 * the deleted entry's own page.
 */
export function removeDeleted(s: Snapshot): Snapshot {
  const gone = new Set(s.transactions.filter((t) => t.deleted_at).map((t) => t.id));
  if (!gone.size) return { ...s, deleted: { transactions: [], entries: [], lines: [] } };
  const deletedEntries = new Set(
    s.entries.filter((e) => gone.has(e.transaction_id)).map((e) => e.id),
  );
  return {
    ...s,
    transactions: s.transactions.filter((t) => !gone.has(t.id)),
    entries: s.entries.filter((e) => !deletedEntries.has(e.id)),
    lines: s.lines.filter((l) => !deletedEntries.has(l.entry_id)),
    deleted: {
      transactions: s.transactions.filter((t) => gone.has(t.id)),
      entries: s.entries.filter((e) => deletedEntries.has(e.id)),
      lines: s.lines.filter((l) => deletedEntries.has(l.entry_id)),
    },
  };
}
