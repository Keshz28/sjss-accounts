'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteTransaction } from '@/lib/server/actions';
import { useHydrated } from './use-hydrated';
/**
 * Delete button for one entry. Asks first, says plainly what happens to the totals, and shows
 * the database's reason if it can't be deleted (for example, a closed month).
 */
export function DeleteEntry({
  id,
  name,
  amount,
  posted,
  withReason = false,
  after,
}: {
  id: string;
  name: string;
  amount: string;
  posted: boolean;
  withReason?: boolean;
  /** Where to go once deleted (the entry's own page would show it as deleted). */
  after?: string;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const remove = async () => {
    const question = posted
      ? `Delete “${name}” (${amount})?\n\nIt will be removed from every total, report and project, as if it had never been entered. A record stays in the audit history. This can't be undone.`
      : `Delete the draft “${name}” (${amount})?\n\nDrafts don't affect any totals. This can't be undone.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    const r = await deleteTransaction(id, reason);
    setBusy(false);
    if (!r.ok) {
      setMessage(r.message);
      if (!withReason) window.alert(`Could not delete: ${r.message}`);
      return;
    }
    if (after) router.push(after);
    router.refresh();
  };
  if (!withReason)
    return (
      <button
        type="button"
        className="text-button danger-text"
        disabled={!hydrated || busy}
        onClick={remove}
        aria-label={`Delete ${name}`}
      >
        {busy ? 'Deleting…' : 'Delete'}
      </button>
    );
  return (
    <details className="delete-entry">
      <summary>Delete this entry</summary>
      <p className="field-hint">
        {posted
          ? 'Use this for an entry that should never have been made (wrong project, duplicate, mistake). It is cancelled on its own date, so every total comes out as if it was never entered. To fix details instead, use Edit entry.'
          : 'This draft has not affected any totals. Deleting it just removes it.'}
      </p>
      <label>
        Reason (optional)
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={400}
          placeholder="e.g. Entered under the wrong project"
        />
      </label>
      <button type="button" className="danger" disabled={!hydrated || busy} onClick={remove}>
        {busy ? 'Deleting…' : 'Delete entry'}
      </button>
      {message && (
        <p role="alert" className="notice">
          {message}
        </p>
      )}
    </details>
  );
}
