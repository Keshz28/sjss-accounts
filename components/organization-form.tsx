'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveOrganization } from '@/lib/server/actions';
import type { Organization } from '@/lib/domain/types';
export function OrganizationForm({ org }: { org?: Organization }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const router = useRouter();
  return (
    <fieldset className="form-boundary" disabled={!hydrated}>
      <form
        method="post"
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const d = new FormData(e.currentTarget);
          const result = await saveOrganization(
            {
              name: d.get('name'),
              country: d.get('country'),
              currency: d.get('currency'),
              timezone: d.get('timezone'),
              basis: d.get('basis'),
              legal_setup: d.get('legal_setup'),
              tax_setup: d.get('tax_setup'),
              retention_months: d.get('retention_months')
                ? Number(d.get('retention_months'))
                : null,
              confirmed: d.get('confirmed') === 'on',
            },
            !org,
          );
          setMessage(result.message);
          setBusy(false);
          if (result.ok) {
            router.push('/');
            router.refresh();
          }
        }}
      >
        <div className="form-grid">
          <label>
            Business name
            <input
              name="name"
              defaultValue={org?.name ?? 'SJSS'}
              required
              minLength={2}
              maxLength={120}
            />
          </label>
          <label>
            Country / jurisdiction
            <input name="country" defaultValue={org?.country ?? 'Malaysia'} required />
          </label>
          <label>
            Base currency
            <input
              name="currency"
              defaultValue={org?.currency ?? 'MYR'}
              required
              pattern="[A-Z]{3}"
              maxLength={3}
            />
            <small>Locked once transactions exist.</small>
          </label>
          <label>
            Business timezone
            <input name="timezone" defaultValue={org?.timezone ?? 'Asia/Kuala_Lumpur'} required />
          </label>
          <label>
            Reporting preference
            <select name="basis" defaultValue={org?.basis ?? 'cash'}>
              <option value="cash">Cash — when money is paid/received</option>
              <option value="accrual">Accrual — on bill/journal date</option>
            </select>
          </label>
          <label>
            Retention review interval (months)
            <input
              name="retention_months"
              type="number"
              min={1}
              max={1200}
              defaultValue={org?.retention_months ?? ''}
            />
            <small>
              Optional planning setting. No automatic deletion or legal period is assumed.
            </small>
          </label>
          <label>
            Legal setup (optional)
            <input
              name="legal_setup"
              defaultValue={org?.legal_setup ?? ''}
              placeholder="Not configured"
            />
          </label>
          <label>
            Tax/SST setup (optional)
            <input
              name="tax_setup"
              defaultValue={org?.tax_setup ?? ''}
              placeholder="Not configured — no automatic taxes"
            />
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" name="confirmed" defaultChecked={org?.confirmed ?? false} /> I have
          reviewed the business name, currency, timezone, and reporting basis.
        </label>
        <p className="notice">
          Staff payments are a recording register. Statutory payroll, invoicing, inventory, and tax
          filing are not enabled. Tax amounts entered on transactions are informational and included
          in the gross amount.
        </p>
        {message && (
          <p role="status" className="notice">
            {message}
          </p>
        )}
        <button disabled={busy}>
          {busy ? 'Saving…' : org ? 'Save business settings' : 'Create business workspace'}
        </button>
      </form>
    </fieldset>
  );
}
