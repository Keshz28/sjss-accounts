import { selectedProject } from '@/lib/domain/projects';
import { z } from 'zod';
import { dateSchema, monthRange, today } from '@/lib/domain/validation';
import { reportNames, type ReportKind, type Filters } from '@/lib/domain/reports';
import type { Snapshot } from '@/lib/domain/types';
export function reportFilters(
  q: Record<string, string | undefined>,
  s: Snapshot,
): { kind: ReportKind; filters: Filters } {
  const range = monthRange(today(s.org.timezone));
  const project = selectedProject(q.project, s.projects);
  const filters = z
    .object({
      from: dateSchema,
      to: dateSchema,
      basis: z.enum(['cash', 'accrual']),
      account: z.uuid().optional(),
      payee: z.string().max(160).optional(),
      staff: z.uuid().optional(),
      method: z.enum(['cash', 'bank_transfer', 'card', 'other', 'unpaid']).optional(),
    })
    .parse({
      from: q.from || range.from,
      to: q.to || range.to,
      basis: q.basis || s.org.basis,
      account: q.account || undefined,
      payee: q.payee || undefined,
      staff: q.staff || undefined,
      method: q.method || undefined,
    });
  if (filters.from > filters.to) throw new Error('Start date must be on or before end date.');
  if (s.membership.role === 'staff')
    throw new Error('Bookkeeper access is required to view financial reports.');
  const kind = (Object.hasOwn(reportNames, q.kind ?? '') ? q.kind : 'expenses') as ReportKind;
  if (
    ['balance-sheet', 'trial-balance', 'cash-movement', 'reconciliation', 'payables'].includes(
      kind,
    ) &&
    (filters.payee ||
      filters.staff ||
      filters.method ||
      (['balance-sheet', 'trial-balance'].includes(kind) && filters.account))
  )
    throw new Error(
      'Clear dimension filters for this whole-ledger/as-of report. Use General ledger for a filtered account view.',
    );
  if (kind === 'staff' && filters.payee)
    throw new Error('Use the staff filter for this report; a vendor/payee filter does not apply.');
  return { kind, filters: { ...filters, project } };
}
