import { z } from 'zod';
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
  .refine((v) => {
    const d = new Date(`${v}T12:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === v;
  }, 'Enter a valid calendar date.');
const amount = z
  .string()
  .regex(/^\d+(\.\d{1,4})?$/, 'Enter a positive decimal amount.')
  .max(20);
const optionalId = z.union([z.uuid(), z.literal(''), z.null()]).optional();
export const staffSchema = z.object({
  name: z.string().trim().min(1, 'Enter the staff member’s name.').max(160),
  description: z.string().trim().max(500).default(''),
});
export const projectSchema = z.object({
  name: z.string().trim().min(1, 'Enter a project name.').max(160),
  description: z.string().trim().max(1000).default(''),
});
export const projectFilterSchema = z.union([z.uuid(), z.literal('general')]).optional();
export const transactionSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(0),
    kind: z.enum([
      'expense',
      'income',
      'staff_payment',
      'transfer',
      'contribution',
      'drawing',
      'refund',
      'credit_note',
      'bill',
      'bill_payment',
      'adjustment',
    ]),
    date: dateSchema,
    description: z.string().trim().min(2, 'Describe the business purpose.').max(500),
    payee: z.string().trim().max(160),
    contact_id: optionalId,
    staff_id: optionalId,
    project_id: optionalId,
    new_project: projectSchema.extend({ id: z.uuid() }).nullable().optional(),
    new_staff: staffSchema.extend({ id: z.uuid() }).nullable().optional(),
    payment_account_id: optionalId,
    payment_method: z.enum(['cash', 'bank_transfer', 'card', 'other', 'unpaid']),
    reference: z.string().trim().max(100),
    related_id: optionalId,
    due_date: z.union([dateSchema, z.literal(''), z.null()]).optional(),
    tax_amount: amount,
    tax_code: z.string().max(40),
    tax_rate: z.string().max(40),
    notes: z.string().max(2000),
    tags: z.string().max(200),
    splits: z
      .array(
        z.object({
          account_id: z.uuid(),
          amount,
          side: z.enum(['debit', 'credit']),
          item: z.string().trim().max(160, 'Keep each item name to 160 characters.').optional(),
        }),
      )
      .min(1)
      .max(50),
    payroll: z
      .object({
        period_start: dateSchema,
        period_end: dateSchema,
        gross: amount,
        additions: amount,
        reimbursements: amount,
        deductions: amount,
        employer: amount,
        expense_account_id: z.uuid(),
        liability_account_id: z.uuid(),
        statutory_note: z.string().max(2000),
      })
      .nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.new_project && v.project_id)
      ctx.addIssue({ code: 'custom', message: 'Choose an existing project or create a new one.' });
    if (v.kind === 'staff_payment' && (!v.payroll || (!v.staff_id && !v.new_staff)))
      ctx.addIssue({
        code: 'custom',
        message:
          'Select an existing staff member or enter a new name, and complete the pay breakdown.',
      });
    if (v.new_staff && (v.kind !== 'staff_payment' || v.staff_id))
      ctx.addIssue({
        code: 'custom',
        message: 'Choose either an existing or a new staff member for a staff payment.',
      });
    if (v.payroll && v.payroll.period_end < v.payroll.period_start)
      ctx.addIssue({ code: 'custom', message: 'Pay period end must follow its start.' });
  });
export type TransactionInput = z.infer<typeof transactionSchema>;
export const organizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  country: z.string().min(2).max(80),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().refine((v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, 'Use a valid IANA timezone.'),
  basis: z.enum(['cash', 'accrual']),
  legal_setup: z.string().max(500),
  tax_setup: z.string().max(500),
  confirmed: z.boolean(),
  retention_months: z.number().int().min(1).max(1200).nullable(),
});
export function today(timezone = 'Asia/Kuala_Lumpur', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function monthRange(date: string) {
  const start = `${date.slice(0, 7)}-01`;
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return { from: start, to: d.toISOString().slice(0, 10) };
}
