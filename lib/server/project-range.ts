import type { Snapshot } from '@/lib/domain/types';
import { dateSchema, today } from '@/lib/domain/validation';
export function projectRange(q: Record<string, string | undefined>, s: Snapshot) {
  const current = today(s.org.timezone);
  const first = s.entries.map((entry) => entry.date).sort()[0] ?? current;
  const from = dateSchema.parse(q.from || (first < current ? first : current));
  const to = dateSchema.parse(q.to || current);
  if (from > to) throw new Error('Start date must be on or before end date.');
  return { from, to, basis: s.org.basis };
}
