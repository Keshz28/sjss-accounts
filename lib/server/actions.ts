'use server';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { asUser, asSystem } from './db';
import { context, snapshot } from './data';
import {
  organizationSchema,
  dateSchema,
  staffSchema,
  projectSchema,
} from '@/lib/domain/validation';
import { prepareTransaction } from '@/lib/domain/accounting';
import { minor } from '@/lib/domain/money';
import { today } from '@/lib/domain/validation';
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
/**
 * Edits a posted entry the accountable way: in ONE database transaction the original is
 * reversed on its own date, the corrected version is saved and posted, and the original's
 * receipts are copied to it. Reports change as if the entry had been right from the start,
 * while the audit trail keeps both. If any step fails, nothing changes.
 */
export async function replaceTransaction(raw: TransactionInput, replaces: string): Promise<Result> {
  try {
    const s = await snapshot();
    if (s.membership.role === 'staff') throw new Error('Bookkeeper access required to edit.');
    const original = s.transactions.find((t) => t.id === z.uuid().parse(replaces));
    if (!original || original.status !== 'posted')
      throw new Error('Only posted entries can be edited. Reload the page and try again.');
    if (raw.id === original.id) throw new Error('The corrected entry needs its own ID.');
    const p = prepareTransaction(raw, s.accounts, s.org.precision);
    const { user } = await context();
    const org = s.org.id;
    const data = await asUser(user.id, async (sql) => {
      const call = async (fn: string, params: unknown[]) =>
        (await sql<{ result: Json }>(`select ${fn} as result`, params))[0].result;
      // Reverse first, so the duplicate payee/reference check doesn't trip on the original.
      await call('public.accounting_command($1, $2, $3::jsonb)', [
        org,
        'reverse',
        JSON.stringify({
          id: original.id,
          date: original.date,
          reason: `Edited: replaced by corrected entry ${p.id}`,
        }),
      ]);
      const saved = (await call('public.save_transaction_draft($1, $2::jsonb)', [
        org,
        JSON.stringify(p),
      ])) as { version: number };
      await call('public.accounting_command($1, $2, $3::jsonb)', [
        org,
        'post',
        JSON.stringify({ id: p.id, version: saved.version }),
      ]);
      const files = await sql<{ filename: string; mime: string; content: Buffer }>(
        `select a.filename, a.mime, f.content
           from public.attachments a
           join public.attachment_files f on f.org_id = a.org_id and f.attachment_id = a.id
          where a.org_id = $1 and a.transaction_id = $2
          order by a.created_at`,
        [org, original.id],
      );
      for (const f of files)
        await call('public.add_attachment($1, $2::jsonb, $3::bytea)', [
          org,
          JSON.stringify({ transaction_id: p.id, filename: f.filename, mime: f.mime }),
          f.content,
        ]);
      return { id: p.id };
    });
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Changes saved.', data };
  } catch (e) {
    return failure(e);
  }
}
/**
 * Deletes an entry. A draft is simply removed from view. A posted entry is first cancelled by
 * an exact opposite journal on its own date, so no total for any period or project changes
 * compared with never having entered it; both stay in the audit history. All in one database
 * transaction: if any check fails (e.g. a closed month), nothing changes.
 */
export async function deleteTransaction(id: string, reason = ''): Promise<Result> {
  try {
    const { user, membership } = await context();
    if (!membership) throw new Error('Select a business.');
    const p = z
      .object({ id: z.uuid(), reason: z.string().trim().max(400, 'Keep the reason short.') })
      .parse({ id, reason });
    const data = await rpc(user.id, 'public.delete_transaction($1, $2::jsonb)', [
      membership.org_id,
      JSON.stringify(p),
    ]);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Entry deleted. All totals have been updated.', data };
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
const quotationFields = {
  date: dateSchema,
  reference: z.string().trim().max(100, 'Keep the quote number to 100 characters.').default(''),
  description: z.string().trim().max(300, 'Keep the description to 300 characters.').default(''),
  amount: z.string().trim().min(1, 'Enter the quoted amount.'),
};
const schemas = {
  project: projectSchema.extend({
    quoted_amount: z.string().trim().optional().default(''),
    quote_date: z
      .union([dateSchema, z.literal('')])
      .optional()
      .default(''),
  }),
  quotation: z.object({ project_id: z.uuid(), ...quotationFields }),
  quotation_update: z.object({ id: z.uuid(), ...quotationFields }),
  quotation_delete: z.object({ id: z.uuid() }),
  quotation_file_delete: z.object({ id: z.uuid() }),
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
/**
 * Lets the owner identify a person by email instead of user ID. Only the owner may look
 * people up, so nobody else can use this to test whether an email has an account.
 */
async function resolveMember(payload: unknown, role: string): Promise<unknown> {
  if (!payload || typeof payload !== 'object') return payload;
  const value = String((payload as { user_id?: unknown }).user_id ?? '').trim();
  if (!value.includes('@')) return { ...payload, user_id: value };
  if (role !== 'owner') throw new Error('Only the owner can manage access.');
  const email = z.email('Enter a valid email address or user ID.').parse(value.toLowerCase());
  const [found] = await asSystem((sql) =>
    sql<{ id: string }>(
      'select id from auth.users where email = $1 and email_confirmed_at is not null',
      [email],
    ),
  );
  if (!found)
    throw new Error(
      `No confirmed account uses ${email}. Ask them to create an account at the sign-in page and click the link in their confirmation email first.`,
    );
  return { ...payload, user_id: found.id };
}
/** Turns the typed amount (e.g. "20,000.50") into minor units using the business currency. */
async function quotationPayload(p: Record<string, unknown>) {
  if (typeof p.amount !== 'string') return p;
  const s = await snapshot();
  const amount = minor(p.amount.replaceAll(',', ''), s.org.precision);
  if (amount <= 0n) throw new Error('Enter a quoted amount greater than zero.');
  return { ...p, amount: amount.toString() };
}
/** Creates a project and, if a price was entered, its first quotation, all or nothing. */
async function createProject(
  userId: string,
  org: string,
  p: z.infer<(typeof schemas)['project']>,
): Promise<Json> {
  const { quoted_amount, quote_date, ...project } = p;
  const quote = quoted_amount
    ? await quotationPayload({
        amount: quoted_amount,
        date: quote_date || today((await snapshot()).org.timezone),
        reference: '',
        description: 'Original quotation',
      })
    : null;
  return asUser(userId, async (sql) => {
    const [{ result }] = await sql<{ result: { id: string } }>(
      'select public.project_command($1, $2, $3::jsonb) as result',
      [org, 'create', JSON.stringify({ ...project, id: crypto.randomUUID() })],
    );
    if (!quote) return result;
    const [{ added }] = await sql<{ added: { id: string } }>(
      'select public.quotation_command($1, $2, $3::jsonb) as added',
      [org, 'add', JSON.stringify({ ...quote, project_id: result.id })],
    );
    return { ...result, quotation_id: added.id };
  });
}
export async function command(action: keyof typeof schemas, payload: unknown): Promise<Result> {
  try {
    if (!Object.hasOwn(schemas, action)) throw new Error('Unknown action.');
    const { user, membership } = await context();
    if (!membership) throw new Error('Create a business first.');
    if (action === 'member' || action === 'remove_member')
      payload = await resolveMember(payload, membership.role);
    const p = schemas[action].parse(payload);
    const data =
      action === 'project'
        ? await createProject(user.id, membership.org_id, schemas.project.parse(payload))
        : action === 'quotation' || action === 'quotation_update' || action === 'quotation_delete'
          ? await rpc(user.id, 'public.quotation_command($1, $2, $3::jsonb)', [
              membership.org_id,
              action === 'quotation' ? 'add' : action === 'quotation_update' ? 'update' : 'delete',
              JSON.stringify(await quotationPayload(p as Record<string, unknown>)),
            ])
          : action === 'quotation_file_delete'
            ? await rpc(user.id, 'public.quotation_file_command($1, $2, $3::jsonb)', [
                membership.org_id,
                'remove',
                JSON.stringify(p),
              ])
            : action === 'project_update'
              ? await rpc(user.id, 'public.project_command($1, $2, $3::jsonb)', [
                  membership.org_id,
                  'update',
                  JSON.stringify(p),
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
/** Reads an uploaded PDF/JPEG/PNG (max 3 MB) and checks its bytes match its type. */
async function readDocument(form: FormData) {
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
  const filename = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 160);
  return { bytes, mime, filename };
}
/** Attaches the quotation document (PDF, or a photo of it) to one quotation. */
export async function uploadQuotationFile(form: FormData): Promise<Result> {
  try {
    const { user, membership } = await context();
    if (!membership) throw new Error('Select a business.');
    const quotationId = z.uuid().parse(form.get('quotation_id'));
    const { bytes, mime, filename } = await readDocument(form);
    // One database transaction; the database re-checks access, size and file signature.
    const data = await rpc(user.id, 'public.quotation_file_command($1, $2, $3::jsonb, $4::bytea)', [
      membership.org_id,
      'add',
      JSON.stringify({ quotation_id: quotationId, filename, mime }),
      Buffer.from(bytes),
    ]);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Quotation file attached.', data };
  } catch (e) {
    return failure(e);
  }
}
export async function uploadReceipt(form: FormData): Promise<Result> {
  try {
    const { user, membership } = await context();
    if (!membership) throw new Error('Select a business.');
    const transactionId = z.uuid().parse(form.get('transaction_id'));
    const { bytes, mime, filename } = await readDocument(form);
    // The file and its attachment record are saved in one database transaction: either both
    // are stored or neither is. The database re-checks access, size and file signature.
    const data = await rpc(user.id, 'public.add_attachment($1, $2::jsonb, $3::bytea)', [
      membership.org_id,
      JSON.stringify({
        transaction_id: transactionId,
        filename,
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
