import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
let db: PGlite;
const alice = '10000000-0000-4000-8000-000000000001',
  bob = '10000000-0000-4000-8000-000000000002';
let org: string, other: string;
let accounts: Record<string, string>;
let expense: string;
async function user(id: string) {
  await db.exec(
    `reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`,
  );
}
async function cmd(action: string, p: unknown, o: string | null = org) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      'select public.accounting_command($1,$2,$3::jsonb) result',
      [o, action, JSON.stringify(p)],
    )
  ).rows[0].result;
}
function draft(overrides: Record<string, unknown> = {}) {
  return {
    id: crypto.randomUUID(),
    version: 0,
    kind: 'expense',
    date: '2026-11-03',
    description: 'Office supplies',
    payee: 'Vendor',
    payment_account_id: accounts['1010'],
    payment_method: 'bank_transfer',
    reference: '',
    tax_amount: '0',
    tax_code: '',
    tax_rate: '',
    notes: '',
    tags: '',
    splits: [{ account_id: accounts['5000'], amount: '12345', side: 'debit' }],
    ...overrides,
  };
}
beforeAll(async () => {
  db = new PGlite();
  // The real migrations, including the platform one that creates roles, auth.uid() and auth.users.
  for (const file of readdirSync('db/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`db/migrations/${file}`, 'utf8'));
  await db.query(
    `insert into auth.users(id,email,password_hash,email_confirmed_at)
     values ($1,'alice@example.test','unused',now()),($2,'bob@example.test','unused',now())`,
    [alice, bob],
  );
  await user(alice);
  org = String(
    (
      await cmd(
        'create_org',
        {
          name: 'Test business',
          country: 'Malaysia',
          currency: 'MYR',
          precision: 2,
          timezone: 'Asia/Kuala_Lumpur',
          basis: 'cash',
        },
        null,
      )
    ).id,
  );
  accounts = Object.fromEntries(
    (await db.query<{ id: string; code: string }>('select id,code from public.accounts')).rows.map(
      (a) => [a.code, a.id],
    ),
  );
  await user(bob);
  other = String(
    (
      await cmd(
        'create_org',
        {
          name: 'Other business',
          country: 'Malaysia',
          currency: 'MYR',
          precision: 2,
          timezone: 'Asia/Kuala_Lumpur',
          basis: 'cash',
        },
        null,
      )
    ).id,
  );
  await user(alice);
});
afterAll(async () => {
  await db?.close();
});
describe('Postgres migration, RLS and atomic accounting', () => {
  it('isolates tenant reads and RPCs', async () => {
    expect((await db.query('select * from public.organizations')).rows).toHaveLength(1);
    await expect(
      cmd('account', { code: 'X', name: 'Intrusion', type: 'expense' }, other),
    ).rejects.toThrow('access');
  });
  it('posts a balanced journal atomically and prevents direct updates', async () => {
    const tx = await cmd('save_draft', draft());
    expense = String(tx.id);
    await cmd('post', { id: expense, version: 1 });
    const balance = await db.query<{ d: string; c: string }>(
      'select sum(debit)::text d,sum(credit)::text c from public.journal_lines',
    );
    expect(balance.rows[0]).toEqual({ d: '12345', c: '12345' });
    await expect(db.exec('update public.journal_lines set debit=0')).rejects.toThrow();
    await expect(cmd('save_draft', draft({ id: expense, version: 2 }))).rejects.toThrow('posted');
  });
  it('keeps tenant-owned foreign keys safe', async () => {
    await user(bob);
    const foreign = (await db.query<{ id: string }>('select id from public.accounts limit 1'))
      .rows[0].id;
    await user(alice);
    await expect(
      cmd('save_draft', draft({ splits: [{ account_id: foreign, amount: '20', side: 'debit' }] })),
    ).rejects.toThrow('account');
  });
  it('rolls back journal header and lines when posting fails', async () => {
    const tx = await cmd(
      'save_draft',
      draft({
        kind: 'adjustment',
        payment_account_id: null,
        splits: [
          { account_id: accounts['5000'], amount: '100', side: 'debit' },
          { account_id: accounts['1010'], amount: '99', side: 'credit' },
        ],
      }),
    );
    await expect(cmd('post', { id: tx.id, version: 1 })).rejects.toThrow('unbalanced');
    expect(
      (await db.query('select id from public.journal_entries where transaction_id=$1', [tx.id]))
        .rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query<{ status: string }>('select status from public.transactions where id=$1', [
          tx.id,
        ])
      ).rows[0].status,
    ).toBe('draft');
  });
  it('keeps originals and creates an opposite reversal with audit', async () => {
    await cmd('reverse', { id: expense, date: '2026-11-04', reason: 'Wrong supplier; replace' });
    const lines = await db.query<{ v: string }>(
      'select sum(debit-credit)::text v from public.journal_lines where account_id=$1',
      [accounts['5000']],
    );
    expect(lines.rows[0].v).toBe('0');
    await expect(
      cmd('reverse', { id: expense, date: '2026-11-04', reason: 'Again' }),
    ).rejects.toThrow('once');
    expect(
      (await db.query("select id from public.audit_events where action='transaction.reversed'"))
        .rows,
    ).toHaveLength(1);
  });
  it('locks periods and audits reopening', async () => {
    await cmd('period', { month: '2026-10-01', closed: true, reason: 'Month approved' });
    await expect(cmd('save_draft', draft({ date: '2026-10-30' }))).rejects.toThrow('closed');
    await cmd('period', { month: '2026-10-01', closed: false, reason: 'Correct receipt' });
    await expect(cmd('save_draft', draft({ date: '2026-10-30' }))).resolves.toHaveProperty('id');
  });
  it('detects duplicate statement imports without posting journals', async () => {
    const payload = {
      account_id: accounts['1010'],
      rows: [{ date: '2026-11-01', description: 'Supplies', reference: 'ABC', amount: '-1000' }],
    };
    expect(await cmd('import_bank', payload)).toEqual({ imported: 1, duplicates_skipped: 0 });
    expect(await cmd('import_bank', payload)).toEqual({ imported: 0, duplicates_skipped: 1 });
  });
  it('returns a consistent snapshot with RLS', async () => {
    const s = (
      await db.query<{ s: { org: { id: string }; accounts: unknown[] } }>(
        'select public.business_snapshot($1) s',
        [org],
      )
    ).rows[0].s;
    expect(s.org.id).toBe(org);
    expect(s.accounts.length).toBeGreaterThan(5);
    expect((await db.query('select public.business_snapshot($1) s', [other])).rows[0]).toEqual({
      s: null,
    });
  });
  it('denies anonymous RPCs', async () => {
    await db.exec('reset role;set role anon');
    await expect(cmd('account', { code: 'X', name: 'Attack', type: 'expense' })).rejects.toThrow(
      'permission denied',
    );
    await user(alice);
  });
  it('enforces payroll privacy and owner-only role administration', async () => {
    const person = await cmd('staff', { name: 'Private employee', staff_code: 'E001' });
    await cmd('member', { user_id: bob, role: 'bookkeeper', payroll_access: false });
    await user(bob);
    expect((await db.query('select * from public.staff where org_id=$1', [org])).rows).toHaveLength(
      0,
    );
    await expect(cmd('staff', { name: 'No', staff_code: 'E2' })).rejects.toThrow('access');
    await expect(cmd('member', { user_id: alice, role: 'staff' })).rejects.toThrow('owner');
    expect(person.id).toBeTruthy();
    await user(alice);
  });
  it('rejects stale draft saves and duplicate posted references', async () => {
    const tx = await cmd('save_draft', draft({ reference: 'UNIQUE-REF' }));
    await expect(cmd('save_draft', draft({ id: tx.id, version: 0 }))).rejects.toThrow('changed');
    await cmd('post', { id: tx.id, version: 1 });
    const duplicate = await cmd('save_draft', draft({ reference: 'UNIQUE-REF' }));
    await expect(cmd('post', { id: duplicate.id, version: 1 })).rejects.toThrow('Duplicate');
  });
  it('requires exact amounts to reconcile and unmatching before reversal', async () => {
    const tx = await cmd('save_draft', draft({ reference: 'MATCH-REF' }));
    await cmd('post', { id: tx.id, version: 1 });
    await cmd('import_bank', {
      account_id: accounts['1010'],
      rows: [
        { date: '2026-11-03', description: 'Match payment', reference: 'MATCH', amount: '-12345' },
      ],
    });
    const bank = (
      await db.query<{ id: string }>(
        "select id from public.bank_statement_lines where reference='MATCH'",
      )
    ).rows[0];
    const cash = (
      await db.query<{ id: string }>(
        'select l.id from public.journal_lines l join public.journal_entries e on e.id=l.entry_id where e.transaction_id=$1 and l.account_id=$2',
        [tx.id, accounts['1010']],
      )
    ).rows[0];
    const match = await cmd('match', { bank_line_id: bank.id, journal_line_id: cash.id });
    await expect(
      cmd('reverse', { id: tx.id, date: '2026-11-04', reason: 'Correction' }),
    ).rejects.toThrow('Unmatch');
    await cmd('unmatch', { id: match.id, reason: 'Wrong bank line' });
    await expect(
      cmd('reverse', { id: tx.id, date: '2026-11-04', reason: 'Correction' }),
    ).resolves.toHaveProperty('id');
  });
  it('denies staff journal access and payroll even with an inappropriate payroll flag', async () => {
    await cmd('member', { user_id: bob, role: 'staff', payroll_access: true });
    await user(bob);
    expect(
      (await db.query('select * from public.journal_lines where org_id=$1', [org])).rows,
    ).toHaveLength(0);
    expect((await db.query('select * from public.staff where org_id=$1', [org])).rows).toHaveLength(
      0,
    );
    const tx = await cmd('save_draft', draft());
    await expect(cmd('post', { id: tx.id, version: 1 })).rejects.toThrow('Bookkeeper');
    await expect(cmd('save_draft', draft({ kind: 'income' }))).rejects.toThrow(
      'own expense drafts',
    );
    await user(alice);
    await cmd('member', { user_id: bob, role: 'bookkeeper', payroll_access: false });
  });
  it('stores private receipt files atomically and rejects cross-tenant or disguised files', async () => {
    const tx = await cmd('save_draft', draft());
    const pdf = new TextEncoder().encode('%PDF-1.4 test receipt');
    const attach = (o: string, payload: object, bytes: Uint8Array) =>
      db.query<{ r: Record<string, unknown> }>('select public.add_attachment($1,$2::jsonb,$3) r', [
        o,
        JSON.stringify(payload),
        bytes,
      ]);
    const meta = { transaction_id: tx.id, filename: 'Receipt.pdf', mime: 'application/pdf' };
    const saved = (await attach(org, meta, pdf)).rows[0].r;
    // The database chooses the storage path and size; callers cannot supply them.
    expect(saved.path).toBe(`${org}/${tx.id}/${saved.id}.pdf`);
    expect(saved.size).toBe(pdf.length);
    const stored = await db.query<{ content: Uint8Array }>(
      'select content from public.attachment_files where attachment_id=$1',
      [saved.id],
    );
    expect(new TextDecoder().decode(stored.rows[0].content)).toBe('%PDF-1.4 test receipt');
    // The old "link a file uploaded elsewhere" command can no longer create attachment rows.
    await expect(
      cmd('attachment', { ...meta, path: `${org}/${tx.id}/x.pdf`, size: 5 }),
    ).rejects.toThrow('receipt upload');
    await expect(
      attach(org, meta, new TextEncoder().encode('MZ executable pretending to be a PDF')),
    ).rejects.toThrow('do not match');
    await expect(attach(other, meta, pdf)).rejects.toThrow('access');
    await expect(
      db.query(
        'insert into public.attachment_files(attachment_id,org_id,content) values($1,$2,$3)',
        [crypto.randomUUID(), org, pdf],
      ),
    ).rejects.toThrow('permission denied');
    await db.exec('reset role');
    // Originals are append-only even for the owner connection.
    await expect(db.exec('delete from public.attachment_files')).rejects.toThrow('append-only');
    await expect(db.exec("update public.attachments set filename='x'")).rejects.toThrow(
      'append-only',
    );
    const stranger = '10000000-0000-4000-8000-000000000003';
    await db.query(
      "insert into auth.users(id,email,password_hash) values($1,'stranger@example.test','unused')",
      [stranger],
    );
    await user(stranger);
    expect((await db.query('select * from public.attachments')).rows).toHaveLength(0);
    expect((await db.query('select * from public.attachment_files')).rows).toHaveLength(0);
    await user(alice);
  });
  it('never exposes accounts, password hashes, sessions or email tokens to app users', async () => {
    for (const table of ['users', 'sessions', 'email_tokens', 'rate_limits'])
      await expect(db.query(`select * from auth.${table}`)).rejects.toThrow('permission denied');
    expect((await db.query<{ id: string }>('select auth.uid() as id')).rows[0].id).toBe(alice);
  });
  it('defers balance enforcement even for privileged SQL and rolls back incomplete journals', async () => {
    const untouched = await cmd('save_draft', draft());
    await db.exec('reset role');
    await expect(
      db.query(
        'insert into public.journal_entries(org_id,transaction_id,date,description,reversal_of) values($1,$2,$3,$4,$5)',
        [org, untouched.id, '2026-11-03', 'Invalid direct write', null],
      ),
    ).rejects.toThrow('Journal must contain');
    await expect(db.exec('delete from public.journal_lines')).rejects.toThrow('append-only');
    await user(alice);
  });

  it('revokes live membership immediately without deleting history', async () => {
    await cmd('remove_member', { user_id: bob });
    await user(bob);
    expect(
      (await db.query('select * from public.organizations where id=$1', [org])).rows,
    ).toHaveLength(0);
    await expect(cmd('account', { code: '9', name: 'Blocked', type: 'expense' })).rejects.toThrow(
      'access',
    );
    await user(alice);
  });
});

async function staffRpc(
  name: 'create_staff_member' | 'save_transaction_draft',
  payload: unknown,
  tenant = org,
) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      `select public.${name}($1,$2::jsonb) result`,
      [tenant, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
function inlineStaffPayment(overrides: Record<string, unknown> = {}) {
  return {
    ...draft(),
    kind: 'staff_payment',
    staff_id: '',
    new_staff: {
      id: crypto.randomUUID(),
      name: 'New inline staff',
      description: 'Part-time assistant on the afternoon shift',
    },
    splits: [{ account_id: accounts['5300'], amount: '10000', side: 'debit' }],
    payroll: {
      period_start: '2026-11-01',
      period_end: '2026-11-03',
      gross: '10000',
      additions: '0',
      reimbursements: '0',
      deductions: '0',
      employer: '0',
      expense_account_id: accounts['5300'],
      liability_account_id: accounts['2100'],
      statutory_note: '',
    },
    ...overrides,
  };
}
describe('staff descriptions and inline creation', () => {
  it('stores free-text descriptions without unique or identifier-length restrictions', async () => {
    const description = 'Driver and occasional delivery assistant. '.repeat(3);
    const a = await staffRpc('create_staff_member', { name: 'First person', description });
    const b = await staffRpc('create_staff_member', { name: 'Second person', description });
    expect(a.description).toBe(description.trim());
    expect(b.description).toBe(description.trim());
    expect(a.staff_code).not.toBe(b.staff_code);
  });
  it('creates a person and staff-payment draft atomically, then posts a balanced journal', async () => {
    const input = inlineStaffPayment();
    const tx = await staffRpc('save_transaction_draft', input);
    expect(tx.staff_id).toBe(input.new_staff.id);
    expect(
      (
        await db.query<{ description: string }>(
          'select description from public.staff where id=$1',
          [tx.staff_id],
        )
      ).rows[0].description,
    ).toBe(input.new_staff.description);
    await cmd('post', { id: tx.id, version: 1 });
    expect(
      (
        await db.query<{ net: string }>(
          'select sum(l.debit-l.credit)::text net from public.journal_lines l join public.journal_entries e on e.id=l.entry_id where e.transaction_id=$1',
          [tx.id],
        )
      ).rows[0].net,
    ).toBe('0');
  });
  it('rolls back new staff and audit records when the draft fails', async () => {
    const input = inlineStaffPayment({ date: '2026-09-01' });
    await cmd('period', { month: '2026-09-01', closed: true, reason: 'Closed test month' });
    await expect(staffRpc('save_transaction_draft', input)).rejects.toThrow('closed');
    expect(
      (await db.query('select id from public.staff where id=$1', [input.new_staff.id])).rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query('select id from public.audit_events where record_id=$1', [
          input.new_staff.id,
        ])
      ).rows,
    ).toHaveLength(0);
  });
  it('makes staff creation idempotent without overwriting existing details', async () => {
    const payload = {
      id: crypto.randomUUID(),
      name: 'Retry-safe person',
      description: 'Delivery assistant',
    };
    const a = await staffRpc('create_staff_member', payload);
    const b = await staffRpc('create_staff_member', payload);
    expect(a.id).toBe(b.id);
    await expect(
      staffRpc('create_staff_member', { ...payload, description: 'Changed' }),
    ).rejects.toThrow('different details');
  });
  it('retains staff restrictions and tenant isolation for both new RPCs', async () => {
    await expect(
      staffRpc('create_staff_member', { name: 'Blocked', description: '' }, other),
    ).rejects.toThrow('access');
    await cmd('member', { user_id: bob, role: 'bookkeeper', payroll_access: false });
    await user(bob);
    await expect(
      staffRpc('create_staff_member', { name: 'Blocked', description: '' }),
    ).rejects.toThrow('access');
    await expect(staffRpc('save_transaction_draft', inlineStaffPayment())).rejects.toThrow(
      'access',
    );
    await db.exec('reset role;set role anon');
    await expect(staffRpc('create_staff_member', { name: 'Anonymous' })).rejects.toThrow(
      'permission denied',
    );
    await user(alice);
  });
});

async function projectRpc(action: string, payload: unknown, tenant = org) {
  return (
    await db.query<{ result: Record<string, unknown> }>(
      'select public.project_command($1,$2,$3::jsonb) result',
      [tenant, action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
let projectA: string, projectB: string;
describe('project accounting database rules', () => {
  beforeAll(async () => {
    await user(alice);
    projectA = String(
      (await projectRpc('create', { name: 'Project A', description: 'First concurrent job' })).id,
    );
    projectB = String(
      (await projectRpc('create', { name: 'Project B', description: 'Second concurrent job' })).id,
    );
  });
  it('keeps earlier financial records General and exposes an RLS-filtered project list', async () => {
    expect(
      (
        await db.query<{ project_id: string | null }>(
          'select project_id from public.transactions where id=$1',
          [expense],
        )
      ).rows[0].project_id,
    ).toBeNull();
    const s = (
      await db.query<{ s: { projects: { id: string }[] } }>(
        'select public.business_snapshot($1) s',
        [org],
      )
    ).rows[0].s;
    expect(s.projects.map((p) => p.id)).toEqual(expect.arrayContaining([projectA, projectB]));
  });
  it('creates a project with its first draft atomically and copies its project into posted journals', async () => {
    const project = {
      id: crypto.randomUUID(),
      name: 'Inline project',
      description: 'Created from a transaction',
    };
    const tx = await staffRpc(
      'save_transaction_draft',
      draft({ project_id: '', new_project: project }),
    );
    expect(tx.project_id).toBe(project.id);
    await cmd('post', { id: tx.id, version: 1 });
    expect(
      (
        await db.query<{ project_id: string }>(
          'select project_id from public.journal_entries where transaction_id=$1',
          [tx.id],
        )
      ).rows[0].project_id,
    ).toBe(project.id);
    await expect(projectRpc('create', { name: 'inline PROJECT', description: '' })).rejects.toThrow(
      'already exists',
    );
  });
  it('rejects cross-tenant project selection and project updates', async () => {
    await user(bob);
    const foreign = await projectRpc(
      'create',
      { name: 'Another business project', description: '' },
      other,
    );
    await user(alice);
    await expect(
      staffRpc('save_transaction_draft', draft({ project_id: foreign.id })),
    ).rejects.toThrow('active project in this business');
    await expect(
      projectRpc('update', {
        id: foreign.id,
        name: 'Intrusion',
        description: '',
        status: 'active',
      }),
    ).rejects.toThrow('not found');
  });
  it('rolls back inline project and staff creation if the transaction fails', async () => {
    const project = { id: crypto.randomUUID(), name: 'Failed project', description: '' };
    const input = inlineStaffPayment({ date: '2026-09-01', project_id: '', new_project: project });
    await expect(staffRpc('save_transaction_draft', input)).rejects.toThrow('closed');
    expect(
      (await db.query('select id from public.projects where id=$1', [project.id])).rows,
    ).toHaveLength(0);
    expect(
      (await db.query('select id from public.staff where id=$1', [input.new_staff.id])).rows,
    ).toHaveLength(0);
  });
  it('retains project identity on reversals and prevents archived projects accepting posts', async () => {
    const posted = await staffRpc('save_transaction_draft', draft({ project_id: projectA }));
    await cmd('post', { id: posted.id, version: 1 });
    const pending = await staffRpc('save_transaction_draft', draft({ project_id: projectA }));
    await projectRpc('update', {
      id: projectA,
      name: 'Project A',
      description: 'First concurrent job',
      status: 'archived',
    });
    await expect(cmd('post', { id: pending.id, version: 1 })).rejects.toThrow('active project');
    expect(
      (
        await db.query('select id from public.journal_entries where transaction_id=$1', [
          pending.id,
        ])
      ).rows,
    ).toHaveLength(0);
    await expect(
      staffRpc('save_transaction_draft', draft({ project_id: projectA })),
    ).rejects.toThrow('active project');
    await cmd('reverse', {
      id: posted.id,
      date: '2026-11-05',
      reason: 'Correct this project purchase',
    });
    expect(
      (
        await db.query<{ project_id: string }>(
          'select project_id from public.journal_entries where transaction_id=$1',
          [posted.id],
        )
      ).rows.map((e) => e.project_id),
    ).toEqual([projectA, projectA]);
    await projectRpc('update', {
      id: projectA,
      name: 'Project A',
      description: 'First concurrent job',
      status: 'active',
    });
  });
  it('prevents silently moving a posted transaction to another project', async () => {
    const tx = await staffRpc('save_transaction_draft', draft({ project_id: projectA }));
    await cmd('post', { id: tx.id, version: 1 });
    await expect(
      staffRpc('save_transaction_draft', draft({ id: tx.id, version: 2, project_id: projectB })),
    ).rejects.toThrow('posted');
    await db.exec('reset role');
    await expect(
      db.query('update public.transactions set project_id=$1 where id=$2', [projectB, tx.id]),
    ).rejects.toThrow('cannot be edited');
    await user(alice);
  });
  it('enforces matching bill/payment projects even when the older RPC is called directly', async () => {
    const bill = await staffRpc(
      'save_transaction_draft',
      draft({
        kind: 'bill',
        project_id: projectB,
        payment_account_id: accounts['2000'],
        payment_method: 'unpaid',
      }),
    );
    await cmd('post', { id: bill.id, version: 1 });
    const payment = draft({
      kind: 'bill_payment',
      related_id: bill.id,
      project_id: '',
      splits: [{ account_id: accounts['2000'], amount: '12345', side: 'debit' }],
    });
    await expect(staffRpc('save_transaction_draft', payment)).rejects.toThrow('same project');
    const bypass = await cmd('save_draft', payment);
    await expect(cmd('post', { id: bypass.id, version: 1 })).rejects.toThrow('same project');
    const correct = await staffRpc('save_transaction_draft', {
      ...payment,
      id: crypto.randomUUID(),
      project_id: projectB,
    });
    await cmd('post', { id: correct.id, version: 1 });
    expect(correct.project_id).toBe(projectB);
  });
  it('allows staff to select a project for their own expense draft but restricts project management', async () => {
    await cmd('member', { user_id: bob, role: 'staff', payroll_access: false });
    await user(bob);
    await expect(projectRpc('create', { name: 'Unauthorized', description: '' })).rejects.toThrow(
      'Bookkeeper',
    );
    const tx = await staffRpc('save_transaction_draft', draft({ project_id: projectB }));
    expect(tx.project_id).toBe(projectB);
    await expect(cmd('post', { id: tx.id, version: 1 })).rejects.toThrow('Bookkeeper');
    await db.exec('reset role;set role anon');
    await expect(projectRpc('create', { name: 'Anonymous' })).rejects.toThrow('permission denied');
    await user(alice);
  });
});

describe('item names on a multi-item receipt', () => {
  it('stores item names in order, keeps them on re-save, and posts one balanced journal', async () => {
    const id = crypto.randomUUID();
    const input = draft({
      id,
      reference: `ITEMS-${id.slice(0, 6)}`,
      splits: [
        { account_id: accounts['5000'], amount: '4000', side: 'debit', item: ' Cement 50kg × 4 ' },
        { account_id: accounts['5000'], amount: '1500', side: 'debit', item: 'Sand' },
        { account_id: accounts['1200'], amount: '25000', side: 'debit', item: 'Drill' },
        { account_id: accounts['5000'], amount: '500', side: 'debit' },
      ],
    });
    const saved = await staffRpc('save_transaction_draft', input);
    expect(saved.amount).toBe(31000);
    const rows = async () =>
      (
        await db.query<{ item: string; amount: string; position: number }>(
          'select item, amount::text, position from public.transaction_splits where transaction_id=$1 order by position',
          [id],
        )
      ).rows;
    expect(await rows()).toEqual([
      { item: 'Cement 50kg × 4', amount: '4000', position: 0 },
      { item: 'Sand', amount: '1500', position: 1 },
      { item: 'Drill', amount: '25000', position: 2 },
      { item: '', amount: '500', position: 3 },
    ]);
    // Editing the draft replaces the lines rather than duplicating them.
    await staffRpc('save_transaction_draft', {
      ...input,
      version: 1,
      splits: input.splits.slice(1),
    });
    expect((await rows()).map((r) => r.item)).toEqual(['Sand', 'Drill', '']);
    await cmd('post', { id, version: 2 });
    const totals = await db.query<{ d: string; c: string }>(
      `select sum(l.debit)::text d, sum(l.credit)::text c from public.journal_lines l
       join public.journal_entries e on e.id = l.entry_id where e.transaction_id = $1`,
      [id],
    );
    expect(totals.rows[0]).toEqual({ d: '27000', c: '27000' });
    // Lines of a posted entry cannot be rewritten through the draft path.
    await expect(staffRpc('save_transaction_draft', { ...input, version: 3 })).rejects.toThrow();
  });
  it('rejects over-long item names', async () => {
    await expect(
      staffRpc(
        'save_transaction_draft',
        draft({
          splits: [
            { account_id: accounts['5000'], amount: '100', side: 'debit', item: 'x'.repeat(161) },
          ],
        }),
      ),
    ).rejects.toThrow('160');
  });
});

describe('project quotations', () => {
  async function quote(action: string, payload: unknown, tenant = org) {
    return (
      await db.query<{ result: Record<string, unknown> }>(
        'select public.quotation_command($1,$2,$3::jsonb) result',
        [tenant, action, JSON.stringify(payload)],
      )
    ).rows[0].result;
  }
  async function quotationsFor(project: string) {
    return (
      await db.query<{ description: string; amount: string; reference: string }>(
        'select description, amount::text, reference from public.project_quotations where project_id=$1 order by created_at',
        [project],
      )
    ).rows;
  }
  it('adds the first quote and extra-work quotes, then edits and removes them with an audit trail', async () => {
    await user(alice);
    const project = String(
      (await projectRpc('create', { name: 'Quoted job', description: '' })).id,
    );
    const first = await quote('add', {
      project_id: project,
      date: '2026-11-01',
      amount: '5000000',
      reference: 'Q-001',
      description: '',
    });
    await quote('add', {
      project_id: project,
      date: '2026-11-20',
      amount: '750000',
      description: '',
    });
    await quote('add', {
      project_id: project,
      date: '2026-11-25',
      amount: '120050',
      description: 'Extra wiring',
    });
    expect(await quotationsFor(project)).toEqual([
      { description: 'Original quotation', amount: '5000000', reference: 'Q-001' },
      { description: 'Additional work', amount: '750000', reference: '' },
      { description: 'Extra wiring', amount: '120050', reference: '' },
    ]);
    await quote('update', {
      id: first.id,
      date: '2026-11-02',
      amount: '5200000',
      reference: 'Q-001a',
      description: 'Original quotation (revised)',
    });
    const extra = (await quotationsFor(project))[2];
    expect(extra.amount).toBe('120050');
    const ids = (
      await db.query<{ id: string }>(
        'select id from public.project_quotations where project_id=$1 order by created_at',
        [project],
      )
    ).rows.map((r) => r.id);
    await quote('delete', { id: ids[2] });
    const total = await db.query<{ total: string }>(
      'select sum(amount)::text total from public.project_quotations where project_id=$1',
      [project],
    );
    expect(total.rows[0].total).toBe('5950000');
    const audit = await db.query<{ action: string }>(
      "select action from public.audit_events where action like 'quotation.%' and record_id = any($1::uuid[]) order by created_at",
      [ids],
    );
    // Rows written in the same instant share a timestamp, so compare as a sorted list.
    expect(audit.rows.map((r) => r.action).sort()).toEqual([
      'quotation.added',
      'quotation.added',
      'quotation.added',
      'quotation.deleted',
      'quotation.updated',
    ]);
    const s = (
      await db.query<{ s: { quotations: { project_id: string }[] } }>(
        'select public.business_snapshot($1) s',
        [org],
      )
    ).rows[0].s;
    expect(s.quotations.filter((q) => q.project_id === project)).toHaveLength(2);
  });
  it('rejects zero or negative amounts, archived projects, other businesses and staff', async () => {
    await user(alice);
    const project = String((await projectRpc('create', { name: 'Rule job', description: '' })).id);
    for (const amount of ['0', '-100'])
      await expect(
        quote('add', { project_id: project, date: '2026-11-01', amount }),
      ).rejects.toThrow('greater than zero');
    const saved = await quote('add', { project_id: project, date: '2026-11-01', amount: '1000' });
    // Another business can neither add to nor change this business's quotations.
    await user(bob);
    await expect(
      quote('add', { project_id: project, date: '2026-11-01', amount: '1000' }, other),
    ).rejects.toThrow('active project');
    await expect(quote('delete', { id: saved.id }, other)).rejects.toThrow('not found');
    // Bob is staff in this business: no quotation access, and none in his snapshot.
    await expect(
      quote('add', { project_id: project, date: '2026-11-01', amount: '1000' }),
    ).rejects.toThrow('Bookkeeper');
    expect(
      (
        await db.query<{ s: { quotations: unknown[] } }>('select public.business_snapshot($1) s', [
          org,
        ])
      ).rows[0].s.quotations,
    ).toEqual([]);
    await expect(db.query('delete from public.project_quotations')).rejects.toThrow(
      'permission denied',
    );
    await user(alice);
    await projectRpc('update', {
      id: project,
      name: 'Rule job',
      description: '',
      status: 'archived',
    });
    await expect(
      quote('add', { project_id: project, date: '2026-11-01', amount: '1000' }),
    ).rejects.toThrow('Reopen an archived project');
    await expect(quote('delete', { id: saved.id })).rejects.toThrow('Reopen an archived project');
  });
});

describe('quotation files', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4\n% quotation\n');
  async function file(
    action: string,
    payload: unknown,
    content: Uint8Array | null = null,
    tenant = org,
  ) {
    return (
      await db.query<{ result: Record<string, unknown> }>(
        'select public.quotation_file_command($1,$2,$3::jsonb,$4::bytea) result',
        [tenant, action, JSON.stringify(payload), content],
      )
    ).rows[0].result;
  }
  async function newQuote(name: string) {
    const project = String((await projectRpc('create', { name, description: '' })).id);
    const q = (
      await db.query<{ result: { id: string } }>(
        'select public.quotation_command($1,$2,$3::jsonb) result',
        [org, 'add', JSON.stringify({ project_id: project, date: '2026-11-01', amount: '500000' })],
      )
    ).rows[0].result;
    return { project, quotation: q.id };
  }
  it('attaches, lists, serves and removes quotation documents with an audit trail', async () => {
    await user(alice);
    const { project, quotation } = await newQuote('Files job');
    const saved = await file(
      'add',
      { quotation_id: quotation, filename: 'Q-001.pdf', mime: 'application/pdf' },
      pdf,
    );
    expect(saved).toMatchObject({
      quotation_id: quotation,
      filename: 'Q-001.pdf',
      size: pdf.length,
      project_id: project,
    });
    expect(saved).not.toHaveProperty('content');
    const second = await file(
      'add',
      { quotation_id: quotation, filename: 'Q-001 revised.pdf', mime: 'application/pdf' },
      pdf,
    );
    // The snapshot lists the files' details but never their contents.
    const s = (
      await db.query<{ s: { quotation_files: Record<string, unknown>[] } }>(
        'select public.business_snapshot($1) s',
        [org],
      )
    ).rows[0].s;
    const listed = s.quotation_files.filter((f) => f.quotation_id === quotation);
    expect(listed.map((f) => f.filename)).toEqual(['Q-001.pdf', 'Q-001 revised.pdf']);
    expect(listed.every((f) => !('content' in f))).toBe(true);
    const stored = await db.query<{ content: Uint8Array }>(
      'select content from public.quotation_files where id=$1',
      [saved.id],
    );
    expect(new TextDecoder().decode(stored.rows[0].content)).toBe('%PDF-1.4\n% quotation\n');
    await file('remove', { id: saved.id });
    const audit = await db.query<{ action: string }>(
      "select action from public.audit_events where action like 'quotation_file.%' and record_id = any($1::uuid[])",
      [[saved.id, second.id]],
    );
    expect(audit.rows.map((r) => r.action).sort()).toEqual([
      'quotation_file.added',
      'quotation_file.added',
      'quotation_file.removed',
    ]);
    // Removing the quotation takes its remaining files with it.
    await db.query('select public.quotation_command($1,$2,$3::jsonb)', [
      org,
      'delete',
      JSON.stringify({ id: quotation }),
    ]);
    expect(
      (await db.query('select 1 from public.quotation_files where quotation_id=$1', [quotation]))
        .rows,
    ).toHaveLength(0);
  });
  it('rejects disguised files, archived projects, other businesses and staff', async () => {
    await user(alice);
    const { project, quotation } = await newQuote('File rules job');
    await expect(
      file(
        'add',
        { quotation_id: quotation, filename: 'x.pdf', mime: 'application/pdf' },
        new TextEncoder().encode('<html>'),
      ),
    ).rejects.toThrow('do not match');
    await expect(
      file('add', { quotation_id: quotation, filename: 'x.pdf', mime: 'text/html' }, pdf),
    ).rejects.toThrow('do not match');
    await expect(
      file(
        'add',
        { quotation_id: quotation, filename: 'x.pdf', mime: 'application/pdf' },
        new Uint8Array(3145729).fill(37),
      ),
    ).rejects.toThrow('up to 3 MB');
    const saved = await file(
      'add',
      { quotation_id: quotation, filename: 'ok.pdf', mime: 'application/pdf' },
      pdf,
    );
    await user(bob);
    // Another business cannot see or touch it.
    await expect(
      file(
        'add',
        { quotation_id: quotation, filename: 'x.pdf', mime: 'application/pdf' },
        pdf,
        other,
      ),
    ).rejects.toThrow('not found');
    await expect(file('remove', { id: saved.id }, null, other)).rejects.toThrow('not found');
    // Bob is staff here: no access to quotation files at all.
    await expect(
      file('add', { quotation_id: quotation, filename: 'x.pdf', mime: 'application/pdf' }, pdf),
    ).rejects.toThrow('Bookkeeper');
    expect((await db.query('select 1 from public.quotation_files')).rows).toHaveLength(0);
    await expect(db.query('delete from public.quotation_files')).rejects.toThrow(
      'permission denied',
    );
    await user(alice);
    await projectRpc('update', {
      id: project,
      name: 'File rules job',
      description: '',
      status: 'archived',
    });
    await expect(
      file('add', { quotation_id: quotation, filename: 'x.pdf', mime: 'application/pdf' }, pdf),
    ).rejects.toThrow('Reopen this project');
    await expect(file('remove', { id: saved.id })).rejects.toThrow('Reopen this project');
  });
});

describe('deleting entries', () => {
  async function del(id: unknown, reason = '', tenant = org) {
    return (
      await db.query<{ result: Record<string, unknown> }>(
        'select public.delete_transaction($1,$2::jsonb) result',
        [tenant, JSON.stringify({ id, reason })],
      )
    ).rows[0].result;
  }
  async function balances() {
    return (
      await db.query<{ code: string; net: string }>(
        `select a.code, coalesce(sum(l.debit - l.credit), 0)::text net
           from public.accounts a left join public.journal_lines l on l.account_id = a.id
          where a.org_id = $1 group by a.code order by a.code`,
        [org],
      )
    ).rows;
  }
  it('cancels a posted entry on its own date so every balance is back where it was', async () => {
    await user(alice);
    const project = String(
      (await projectRpc('create', { name: 'Delete job', description: '' })).id,
    );
    const before = await balances();
    const tx = await staffRpc(
      'save_transaction_draft',
      draft({ project_id: project, date: '2026-11-15', reference: 'DEL-1' }),
    );
    await cmd('post', { id: tx.id, version: 1 });
    expect(await balances()).not.toEqual(before);
    expect(await del(tx.id, 'Wrong project')).toMatchObject({ status: 'reversed' });
    expect(await balances()).toEqual(before);
    const entries = await db.query<{ date: string; reversal_of: string | null }>(
      "select to_char(date,'YYYY-MM-DD') date, reversal_of from public.journal_entries where transaction_id=$1 order by reversal_of nulls first",
      [tx.id],
    );
    // Same date for both, so totals for any period or project are unaffected.
    expect(entries.rows.map((e) => e.date)).toEqual(['2026-11-15', '2026-11-15']);
    expect(entries.rows[1].reversal_of).not.toBeNull();
    const row = (
      await db.query<{ deleted_at: string | null; deleted_reason: string; status: string }>(
        'select deleted_at, deleted_reason, status from public.transactions where id=$1',
        [tx.id],
      )
    ).rows[0];
    expect(row).toMatchObject({ deleted_reason: 'Wrong project', status: 'reversed' });
    expect(row.deleted_at).not.toBeNull();
    expect(
      (
        await db.query(
          "select 1 from public.audit_events where record_id=$1 and action='transaction.deleted'",
          [tx.id],
        )
      ).rows,
    ).toHaveLength(1);
    // The same reference can be used again for the correct entry.
    const again = await staffRpc(
      'save_transaction_draft',
      draft({ date: '2026-11-15', reference: 'DEL-1' }),
    );
    await cmd('post', { id: again.id, version: 1 });
    await expect(del(tx.id)).rejects.toThrow('already deleted');
  });
  it('deletes drafts, which can then never be edited or posted', async () => {
    await user(alice);
    const before = await balances();
    const tx = await staffRpc('save_transaction_draft', draft({ date: '2026-11-16' }));
    await del(tx.id);
    expect(await balances()).toEqual(before);
    await expect(cmd('post', { id: tx.id, version: 1 })).rejects.toThrow('deleted');
    await expect(
      staffRpc('save_transaction_draft', draft({ id: tx.id, version: 1, date: '2026-11-16' })),
    ).rejects.toThrow('deleted');
  });
  it('refuses closed months, already-cancelled entries, staff, and other businesses', async () => {
    await user(alice);
    const posted = await staffRpc('save_transaction_draft', draft({ date: '2026-11-17' }));
    await cmd('post', { id: posted.id, version: 1 });
    // A month closed for the accounts must be reopened first; nothing changes meanwhile.
    await cmd('period', { month: '2026-11-01', closed: true, reason: 'Month end' });
    await expect(del(posted.id)).rejects.toThrow('closed');
    expect(
      (
        await db.query<{ deleted_at: string | null; status: string }>(
          'select deleted_at, status from public.transactions where id=$1',
          [posted.id],
        )
      ).rows[0],
    ).toEqual({ deleted_at: null, status: 'posted' });
    await cmd('period', { month: '2026-11-01', closed: false, reason: 'Fix a mistake' });
    // Bob is staff here: he can delete only his own drafts, never posted entries.
    const aliceDraft = await staffRpc('save_transaction_draft', draft({ date: '2026-11-18' }));
    await user(bob);
    await expect(del(posted.id)).rejects.toThrow('Bookkeeper');
    await expect(del(aliceDraft.id)).rejects.toThrow('own drafts');
    const bobDraft = await staffRpc('save_transaction_draft', draft({ date: '2026-11-18' }));
    await del(bobDraft.id);
    // From his own business he can't reach this one's entries at all.
    await expect(del(posted.id, '', other)).rejects.toThrow('not found');
    await user(alice);
    await cmd('reverse', { id: posted.id, date: '2026-11-17', reason: 'Plain reversal' });
    await expect(del(posted.id)).rejects.toThrow('already cancelled');
    await expect(
      db.query('delete from public.transactions where id=$1', [posted.id]),
    ).rejects.toThrow();
  });
});
