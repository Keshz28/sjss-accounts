'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { command } from '@/lib/server/actions';
export type Field = {
  name: string;
  label: string;
  type?: string;
  options?: { value: string; label: string }[];
  required?: boolean;
  defaultValue?: string;
  hint?: string;
  maxLength?: number;
  inputMode?: 'decimal' | 'text';
  placeholder?: string;
};
export function CommandForm({
  action,
  fields,
  label,
  confirmText,
  className,
}: {
  action: Parameters<typeof command>[0];
  fields: Field[];
  label: string;
  confirmText?: string;
  className?: string;
}) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const router = useRouter();
  return (
    <fieldset className={`form-boundary${className ? ` ${className}` : ''}`} disabled={!hydrated}>
      <form
        method="post"
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (confirmText && !window.confirm(confirmText)) return;
          const form = e.currentTarget,
            d = new FormData(form);
          const payload: Record<string, unknown> = {};
          for (const f of fields)
            payload[f.name] = f.type === 'checkbox' ? d.get(f.name) === 'on' : d.get(f.name);
          setBusy(true);
          const result = await command(action, payload);
          setMessage(result.message);
          setBusy(false);
          if (result.ok) {
            form.reset();
            router.refresh();
          }
        }}
      >
        <div className="form-grid">
          {fields.map((f) =>
            f.type === 'hidden' ? (
              <input key={f.name} type="hidden" name={f.name} defaultValue={f.defaultValue} />
            ) : (
              <label className={f.type === 'checkbox' ? 'checkbox' : ''} key={f.name}>
                {f.label}
                {f.options ? (
                  <select name={f.name} required={f.required} defaultValue={f.defaultValue}>
                    {f.options.map((o) => (
                      <option value={o.value} key={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === 'textarea' ? (
                  <textarea
                    name={f.name}
                    required={f.required}
                    defaultValue={f.defaultValue}
                    maxLength={f.maxLength}
                    rows={3}
                  />
                ) : (
                  <input
                    name={f.name}
                    type={f.type ?? 'text'}
                    required={f.required}
                    defaultValue={f.defaultValue}
                    maxLength={f.maxLength}
                    inputMode={f.inputMode}
                    placeholder={f.placeholder}
                  />
                )}{' '}
                {f.hint && <small>{f.hint}</small>}
              </label>
            ),
          )}
        </div>
        {message && (
          <p role="status" className="notice">
            {message}
          </p>
        )}
        <button disabled={busy}>{busy ? 'Saving…' : label}</button>
      </form>
    </fieldset>
  );
}
