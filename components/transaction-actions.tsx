'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { command, uploadReceipt } from '@/lib/server/actions';
export function TransactionActions({
  id,
  version,
  status,
  date,
  canPost,
}: {
  id: string;
  version: number;
  status: string;
  date: string;
  canPost: boolean;
}) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const router = useRouter();
  return (
    <fieldset className="form-boundary" disabled={!hydrated}>
      <div className="stack">
        {canPost && status === 'draft' && (
          <button
            disabled={busy}
            onClick={async () => {
              if (
                !window.confirm(
                  'Post this draft? The journal will be permanent; corrections require a reversal.',
                )
              )
                return;
              setBusy(true);
              const r = await command('post', { id, version });
              setMessage(r.message);
              setBusy(false);
              router.refresh();
            }}
          >
            Post draft
          </button>
        )}
        {canPost && status === 'posted' && (
          <details>
            <summary>Reverse this posted entry</summary>
            <p className="field-hint">
              The original remains. A dated opposite journal cancels its effect. Create a
              replacement afterwards if needed.
            </p>
            <form
              method="post"
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!window.confirm('Create a permanent reversal of this entry?')) return;
                const d = new FormData(e.currentTarget);
                setBusy(true);
                const r = await command('reverse', {
                  id,
                  date: d.get('date'),
                  reason: d.get('reason'),
                });
                setMessage(r.message);
                setBusy(false);
                router.refresh();
              }}
            >
              <label>
                Reversal date
                <input type="date" name="date" defaultValue={date} required />
              </label>
              <label>
                Reason
                <input name="reason" minLength={3} maxLength={500} required />
              </label>
              <button className="danger" disabled={busy}>
                Reverse entry
              </button>
            </form>
          </details>
        )}
        <form
          method="post"
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const d = new FormData(e.currentTarget);
            d.set('transaction_id', id);
            const r = await uploadReceipt(d);
            setMessage(r.message);
            setBusy(false);
            router.refresh();
          }}
        >
          <label>
            Attach another document
            <input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required />
          </label>
          <small className="muted">Private PDF, PNG, or JPEG, up to 3 MB.</small>
          <button className="secondary" disabled={busy}>
            Upload receipt
          </button>
        </form>
        {message && (
          <p role="status" className="notice">
            {message}
          </p>
        )}
      </div>
    </fieldset>
  );
}
