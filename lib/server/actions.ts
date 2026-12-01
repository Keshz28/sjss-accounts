'use server';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { supabase } from '@/lib/supabase/server';
import { context, snapshot } from './data';
import {
  organizationSchema,
  dateSchema,
  staffSchema,
  projectSchema,
} from '@/lib/domain/validation';
import { prepareTransaction } from '@/lib/domain/accounting';
import type { TransactionInput } from '@/lib/domain/validation';
import type { Json } from '@/lib/supabase/database.types';
export type Result = { ok: boolean; message: string; data?: Json };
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
export async function authAction(_state: Result, form: FormData): Promise<Result> {
  try {
    const email = z.email().parse(form.get('email')),
      password = z
        .string()
        .min(12, 'Use at least 12 characters.')
        .max(128)
        .parse(form.get('password'));
    const db = await supabase();
    const signup = form.get('mode') === 'signup';
    const { error } = signup
      ? await db.auth.signUp({ email, password })
      : await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (signup)
      return {
        ok: true,
        message: 'Account created. Check your email to confirm it, then sign in.',
      };
  } catch (e) {
    return failure(e);
  }
  redirect('/');
}
export async function signOut() {
  const db = await supabase();
  await db.auth.signOut();
  (await cookies()).delete('sjss-org');
  redirect('/login');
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
    const { db, membership } = await context();
    const p = organizationSchema.parse(raw);
    if (!Intl.supportedValuesOf('currency').includes(p.currency))
      throw new Error('Choose a supported ISO currency code.');
    const precision = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: p.currency,
    }).resolvedOptions().maximumFractionDigits;
    const { data, error } = await db.rpc('accounting_command', {
      org_id: create ? null : (membership?.org_id ?? null),
      action: create ? 'create_org' : 'settings',
      payload: { ...p, precision } as Json,
    });
    if (error) throw error;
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
    const { db } = await context();
    const { data, error } = await db.rpc('save_transaction_draft', {
      org_id: s.org.id,
      payload: p as unknown as Json,
    });
    if (error) throw error;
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
    const { db, membership } = await context();
    if (!membership) throw new Error('Create a business first.');
    const { data, error } =
      action === 'project' || action === 'project_update'
        ? await db.rpc('project_command', {
            org_id: membership.org_id,
            action: action === 'project' ? 'create' : 'update',
            payload: { ...p, ...(action === 'project' ? { id: crypto.randomUUID() } : {}) } as Json,
          })
        : action === 'staff'
          ? await db.rpc('create_staff_member', {
              org_id: membership.org_id,
              payload: { ...p, id: crypto.randomUUID() } as Json,
            })
          : await db.rpc('accounting_command', {
              org_id: membership.org_id,
              action,
              payload: p as Json,
            });
    if (error) throw error;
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
    const { db, membership } = await context();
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
    const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
    const path = `${membership.org_id}/${transactionId}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await db.storage
      .from('receipts')
      .upload(path, bytes, { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;
    const { data, error } = await db.rpc('accounting_command', {
      org_id: membership.org_id,
      action: 'attachment',
      payload: {
        transaction_id: transactionId,
        path,
        filename: file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 160),
        mime,
        size: file.size,
      },
    });
    if (error)
      throw new Error(
        `Document uploaded but could not be linked: ${error.message}. Retry the attachment; the draft remains safe.`,
      );
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Receipt attached privately.', data };
  } catch (e) {
    return failure(e);
  }
}
