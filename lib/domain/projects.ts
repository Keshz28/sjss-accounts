import { z } from 'zod';
import type { Project, Snapshot } from './types';
import { projectFilterSchema } from './validation';
export function matchesProject(projectId: string | null | undefined, selection?: string) {
  return !selection || (selection === 'general' ? projectId == null : projectId === selection);
}
export function projectName(projects: Project[], id: string | null | undefined) {
  return id
    ? (projects.find((project) => project.id === id)?.name ?? 'Unavailable project')
    : 'General / business-wide';
}
export function selectedProject(value: string | undefined, projects: Project[]) {
  const selection = projectFilterSchema.parse(value || undefined);
  if (selection && selection !== 'general' && !projects.some((project) => project.id === selection))
    throw new Error('Choose a project in this business.');
  return selection;
}
export function projectParameter(value: unknown) {
  return z.union([z.uuid(), z.literal('general')]).safeParse(value);
}
/**
 * What the customer owes on a project: every quotation added together (the first quote plus
 * any added work), less what they have paid so far. "Paid" is all posted income on the project,
 * net of customer refunds and reversals, over the project's whole life (not a date range).
 */
export function quotationSummary(s: Snapshot, projectId: string) {
  const quotations = s.quotations.filter((q) => q.project_id === projectId);
  const quoted = quotations.reduce((total, q) => total + BigInt(q.amount), 0n);
  const income = new Set(s.accounts.filter((a) => a.type === 'income').map((a) => a.id));
  const entries = new Set(s.entries.filter((e) => e.project_id === projectId).map((e) => e.id));
  const paid = s.lines
    .filter((l) => entries.has(l.entry_id) && income.has(l.account_id))
    .reduce((total, l) => total + BigInt(l.credit) - BigInt(l.debit), 0n);
  return { quotations, quoted, paid, balance: quoted - paid };
}
