'use server';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { asUser } from './db';
import { context, snapshot } from './data';
import {
  organizationSchema,
  dateSchema,
  staffSchema,
  projectSchema,
} from '@/lib/domain/validation';
import { prepareTransaction } from '@/lib/domain/accounting';
import type { TransactionInput } from '@/lib/domain/validation';
import type { Json } from '@/lib/domain/types';
export type Result = { ok: boolean; message: string; data?: Json };
/** Calls one database command as the signed-in user, in its own transaction. */
async function rpc(userId: string, call: string, params: unknown[]): Promise<Json> {
  const [row] = await asUser(userId, (sql) =>
    sql<{ result: Json }>(`select ${call} as result`, params),
  );
  return row.result;
}
function failure(error: unknown): Result {
  return {
    ok: false,
    message:
      error instanceof z.ZodError
        ? error.issues.map((i) => i.message).join(' ')
        : error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error
            ? String(error.message)
            : 'The action could not be completed.',
  };
}
export async function chooseOrganization(form: FormData) {
  const { memberships } = await context();
  const id = String(form.get('org_id'));
  if (!memberships.some((m) => m.org_id === id)) throw new Error('Business access required.');
  (await cookies()).set('sjss-org', id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
  revalidatePath('/', 'layout');
  redirect('/');
}
export async function saveOrganization(raw: unknown, create = false): Promise<Result> {
  try {
    const { user, membership } = await context();
    const p = organizationSchema.parse(raw);
    if (!Intl.supportedValuesOf('currency').includes(p.currency))
      throw new Error('Choose a supported ISO currency code.');
    const precision = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: p.currency,
    }).resolvedOptions().maximumFractionDigits;
    const data = await rpc(user.id, 'public.accounting_command($1, $2, $3::jsonb)', [
      create ? null : (membership?.org_id ?? null),
      create ? 'create_org' : 'settings',
      JSON.stringify({ ...p, precision }),
    ]);
    if (create) {
      const id = (data as { id: string }).id;
      (await cookies()).set('sjss-org', id, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
      });
    }
    revalidatePath('/', 'layout');
    return { ok: true, message: create ? 'Business created.' : 'Settings saved.', data };
  } catch (e) {
    return failure(e);
  }
}
export async function saveDraft(raw: TransactionInput): Promise<Result> {
  try {
    const s = await snapshot();
    const p = prepareTransaction(raw, s.accounts, s.org.precision);
    const { user } = await context();
    const data = await rpc(user.id, 'public.save_transaction_draft($1, $2::jsonb)', [
      s.org.id,
      JSON.stringify(p),
    ]);
    if (p.payment_account_id && s.accounts.some((a) => a.id === p.payment_account_id && a.is_cash))
      (await cookies()).set(`sjss-payment-${s.org.id}`, p.payment_account_id, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 31536000,
      });
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Draft saved.', data };
  } catch (e) {
    return failure(e);
  }
}
const schemas = {
  project: projectSchema,
  project_update: projectSchema.extend({ id: z.uuid(), status: z.enum(['active', 'archived']) }),
  post: z.object({ id: z.uuid(), version: z.number().int().positive() }),
  reverse: z.object({ id: z.uuid(), date: dateSchema, reason: z.string().trim().min(3).max(500) }),
  account: z.object({
    code: z.string().trim().min(1).max(20),
    name: z.string().trim().min(1).max(120),
    type: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
    is_cash: z.boolean(),
  }),
  contact: z.object({
    name: z.string().trim().min(1).max(160),
    kind: z.enum(['vendor', 'customer', 'other']),
  }),
  staff: staffSchema,
  period: z.object({
    month: dateSchema.refine((s) => s.endsWith('-01')),
    closed: z.boolean(),
    reason: z.string().trim().min(3).max(500),
  }),
  remove_member: z.object({ user_id: z.uuid() }),
  member: z.object({
    user_id: z.uuid(),
    role: z.enum(['admin', 'bookkeeper', 'staff']),
    payroll_access: z.boolean(),
  }),
  match: z.object({ bank_line_id: z.uuid(), journal_line_id: z.uuid() }),
  unmatch: z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(500) }),
  import_bank: z.object({
    account_id: z.uuid(),
    rows: z
      .array(
        z.object({
          date: dateSchema,
          description: z.string().trim().min(1).max(500),
          reference: z.string().max(100),
          amount: z
            .string()
            .regex(/^-?\d+$/)
            .refine(
              (v) => BigInt(v) !== 0n && BigInt(v) >= -999999999999n && BigInt(v) <= 999999999999n,
            ),
        }),
      )
      .min(1)
      .max(1000),
  }),
};
export async function command(action: keyof typeof schemas, payload: unknown): Promise<Result> {
  try {
    if (!Object.hasOwn(schemas, action)) throw new Error('Unknown action.');
    const p = schemas[action].parse(payload);
    const { user, membership } = await context();
    if (!membership) throw new Error('Create a business first.');
    const data =
      action === 'project' || action === 'project_update'
        ? await rpc(user.id, 'public.project_command($1, $2, $3::jsonb)', [
            membership.org_id,
            action === 'project' ? 'create' : 'update',
            JSON.stringify({ ...p, ...(action === 'project' ? { id: crypto.randomUUID() } : {}) }),
          ])
        : action === 'staff'
          ? await rpc(user.id, 'public.create_staff_member($1, $2::jsonb)', [
              membership.org_id,
              JSON.stringify({ ...p, id: crypto.randomUUID() }),
            ])
          : await rpc(user.id, 'public.accounting_command($1, $2, $3::jsonb)', [
              membership.org_id,
              action,
              JSON.stringify(p),
            ]);
    revalidatePath('/', 'layout');
    return {
      ok: true,
      message:
        action === 'import_bank'
          ? `Imported ${(data as { imported: number }).imported} lines; skipped ${(data as { duplicates_skipped: number }).duplicates_skipped} likely duplicates.`
          : 'Saved successfully.',
      data,
    };
  } catch (e) {
    return failure(e);
  }
}
export async function uploadReceipt(form: FormData): Promise<Result> {
  try {
    const { user, membership } = await context();
    if (!membership) throw new Error('Select a business.');
    const transactionId = z.uuid().parse(form.get('transaction_id'));
    const file = form.get('file');
    if (!(file instanceof File) || file.size < 1 || file.size > 3 * 1024 * 1024)
      throw new Error('Choose a PDF, PNG, or JPEG up to 3 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = bytes.slice(0, 5).every((b, i) => b === [37, 80, 68, 70, 45][i])
      ? 'application/pdf'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        ? 'image/jpeg'
        : bytes.slice(0, 8).every((b, i) => b === [137, 80, 78, 71, 13, 10, 26, 10][i])
          ? 'image/png'
          : null;
    if (!mime || mime !== file.type)
      throw new Error('The file contents do not match an allowed PDF, JPEG, or PNG.');
    // The file and its attachment record are saved in one database transaction: either both
    // are stored or neither is. The database re-checks access, size and file signature.
    const data = await rpc(user.id, 'public.add_attachment($1, $2::jsonb, $3::bytea)', [
      membership.org_id,
      JSON.stringify({
        transaction_id: transactionId,
        filename: file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 160),
        mime,
      }),
      Buffer.from(bytes),
    ]);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Receipt attached privately.', data };
  } catch (e) {
    return failure(e);
  }
}
