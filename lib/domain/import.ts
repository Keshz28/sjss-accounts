import Papa from 'papaparse';
import { minor } from './money';
import { dateSchema } from './validation';
export interface ImportRow {
  date: string;
  description: string;
  reference: string;
  amount: string;
  duplicate: boolean;
}
export function parseCsv(text: string) {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
  });
  if (result.errors.length) throw new Error(`CSV could not be read: ${result.errors[0].message}`);
  if (result.data.length > 1000) throw new Error('Import up to 1,000 statement rows at a time.');
  if (!result.meta.fields?.length) throw new Error('A header row is required.');
  return { headers: result.meta.fields, rows: result.data };
}
export function importRows(
  rows: Record<string, string>[],
  mapping: {
    date: string;
    description: string;
    amount: string;
    reference: string;
    dateFormat: string;
  },
  precision: number,
): ImportRow[] {
  const seen = new Set<string>();
  return rows.map((r, index) => {
    try {
      let date = r[mapping.date]?.trim();
      if (mapping.dateFormat === 'DD/MM/YYYY') {
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date ?? '');
        if (!m) throw new Error('Expected DD/MM/YYYY.');
        date = `${m[3]}-${m[2]}-${m[1]}`;
      }
      date = dateSchema.parse(date);
      const description = r[mapping.description]?.trim();
      if (!description || description.length > 500)
        throw new Error('Description is required (max 500 characters).');
      const raw = r[mapping.amount]?.trim().replaceAll(',', '');
      const amount = minor(raw ?? '', precision, true);
      if (amount === 0n) throw new Error('Zero statement amounts are not imported.');
      const reference = (r[mapping.reference] ?? '').trim();
      if (reference.length > 100) throw new Error('Reference is too long.');
      const key = JSON.stringify([
        date,
        description.toLowerCase(),
        reference.toLowerCase(),
        String(amount),
      ]);
      const duplicate = seen.has(key);
      seen.add(key);
      return { date, description, reference, amount: String(amount), duplicate };
    } catch (e) {
      throw new Error(`Row ${index + 2}: ${e instanceof Error ? e.message : 'Invalid value.'}`);
    }
  });
}
