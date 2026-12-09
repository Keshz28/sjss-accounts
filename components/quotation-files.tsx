'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText } from 'lucide-react';
import { useHydrated } from './use-hydrated';
import { command, uploadQuotationFile } from '@/lib/server/actions';
type File = { id: string; filename: string; size: number };
const kb = (size: number) =>
  size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`;
/** The documents attached to one quotation: view, download, remove, and attach another. */
export function QuotationFiles({
  quotationId,
  label,
  files,
  editable,
}: {
  quotationId: string;
  label: string;
  files: File[];
  editable: boolean;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function run(task: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(true);
    setMessage('');
    const r = await task();
    setBusy(false);
    if (!r.ok) setMessage(r.message);
    router.refresh();
  }
  return (
    <div className="quote-files">
      {files.map((f) => (
        <span className="quote-file" key={f.id}>
          <FileText size={14} aria-hidden />
          <a href={`/api/quotations/${f.id}`} target="_blank" rel="noopener" className="text-link">
            {f.filename}
          </a>
          <small className="muted">{kb(f.size)}</small>
          <a href={`/api/quotations/${f.id}?download=1`} className="text-link small">
            Download
          </a>
          {editable && (
            <button
              type="button"
              className="text-button danger-text"
              disabled={!hydrated || busy}
              onClick={() => {
                if (!window.confirm(`Remove ${f.filename} from this quotation?`)) return;
                void run(() => command('quotation_file_delete', { id: f.id }));
              }}
            >
              Remove
            </button>
          )}
        </span>
      ))}
      {editable && (
        <label className="quote-attach">
          <span className="text-link">
            {busy ? 'Uploading…' : files.length ? 'Attach another file' : 'Attach quotation PDF'}
          </span>
          <input
            type="file"
            className="sr-only"
            accept="application/pdf,image/png,image/jpeg"
            aria-label={`Attach a file to ${label}`}
            disabled={!hydrated || busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (!file) return;
              const d = new FormData();
              d.set('quotation_id', quotationId);
              d.set('file', file);
              void run(() => uploadQuotationFile(d));
            }}
          />
        </label>
      )}
      {message && (
        <p role="alert" className="notice">
          {message}
        </p>
      )}
    </div>
  );
}
