import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { asUser, configured } from './db';
import { currentUser } from './auth';
import type { Membership, Snapshot } from '@/lib/domain/types';
import { removeDeleted } from '@/lib/domain/deleted';
export const context = cache(async () => {
  if (!configured()) redirect('/setup');
  const user = await currentUser();
  if (!user) redirect('/login');
  let memberships: Membership[];
  try {
    memberships = await asUser(user.id, (sql) =>
      sql<Membership>('select * from public.memberships where user_id = $1', [user.id]),
    );
  } catch {
    throw new Error('Unable to read business membership. Apply the database migration and retry.');
  }
  const selected = (await cookies()).get('sjss-org')?.value;
  const membership = memberships.find((m) => m.org_id === selected) ?? memberships[0];
  return { user, membership, memberships };
});
const monetary = new Set([
  'amount',
  'tax_amount',
  'debit',
  'credit',
  'gross',
  'additions',
  'reimbursements',
  'deductions',
  'employer',
  'net',
]);
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        monetary.has(key) && v !== null ? String(v) : normalize(v),
      ]),
    );
  return value;
}
export const snapshot = cache(async (): Promise<Snapshot> => {
  const { user, membership } = await context();
  if (!membership) redirect('/onboarding');
  let data: unknown;
  try {
    [{ data }] = await asUser(user.id, (sql) =>
      sql<{ data: unknown }>('select public.business_snapshot($1) as data', [membership.org_id]),
    );
  } catch (error) {
    throw new Error(
      `Cannot load accounting data: ${error instanceof Error ? error.message : 'database error'}`,
    );
  }
  const result = normalize(data) as Snapshot;
  if (!result?.org || !result.membership)
    throw new Error('Business access is no longer available.');
  result.projects ??= [];
  result.quotations ??= [];
  result.quotation_files ??= [];
  return removeDeleted(result);
});
