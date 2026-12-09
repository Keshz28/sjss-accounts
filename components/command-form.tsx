'use client';
import { useHydrated } from './use-hydrated';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { command, uploadQuotationFile } from '@/lib/server/actions';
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
  quotationFile,
}: {
  action: Parameters<typeof command>[0];
  fields: Field[];
  label: string;
  confirmText?: string;
  className?: string;
  /** Adds an optional file field; the file is attached to the quotation the form saves. */
  quotationFile?: string;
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
          const file = d.get('quotation_file');
          if (result.ok && file instanceof File && file.size > 0) {
            const saved = result.data as { id?: string; quotation_id?: string } | undefined;
            const quotationId = saved?.quotation_id ?? (action === 'quotation' ? saved?.id : '');
            if (!quotationId) {
              result.message = `${result.message} The file was not attached because no quoted price was entered.`;
            } else {
              const upload = new FormData();
              upload.set('quotation_id', quotationId);
              upload.set('file', file);
              const attached = await uploadQuotationFile(upload);
              result.message = attached.ok
                ? `${result.message} Quotation file attached.`
                : `${result.message} But the file was not attached: ${attached.message} Attach it from the quotation table.`;
            }
          }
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
          {quotationFile && (
            <label>
              {quotationFile}
              <input
                type="file"
                name="quotation_file"
                accept="application/pdf,image/png,image/jpeg"
              />
              <small>PDF, PNG, or JPEG, up to 3 MB.</small>
            </label>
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
