import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { configured, supabase } from '@/lib/supabase/server';
import type { Snapshot } from '@/lib/domain/types';
export const context = cache(async () => {
  if (!configured()) redirect('/setup');
  const db = await supabase();
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user) redirect('/login');
  const { data: memberships, error: me } = await db
    .from('memberships')
    .select('*')
    .eq('user_id', user.id);
  if (me)
    throw new Error('Unable to read business membership. Apply the database migration and retry.');
  const selected = (await cookies()).get('sjss-org')?.value;
  const membership = memberships?.find((m) => m.org_id === selected) ?? memberships?.[0];
  return { db, user, membership, memberships: memberships ?? [] };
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
  const { db, membership } = await context();
  if (!membership) redirect('/onboarding');
  const { data, error } = await db.rpc('business_snapshot', { org_id: membership.org_id });
  if (error) throw new Error(`Cannot load accounting data: ${error.message}`);
  const result = normalize(data) as Snapshot;
  if (!result?.org || !result.membership)
    throw new Error('Business access is no longer available.');
  result.projects ??= [];
  return result;
});
