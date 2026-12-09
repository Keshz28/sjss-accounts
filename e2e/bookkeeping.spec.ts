import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
const real = process.env.E2E_USE_REAL_DATABASE === '1';
test('add a staff name during payment entry and reuse it without duplicates', async ({
  page,
}, info) => {
  test.skip(real, 'Uses a disposable test business.');
  const name = `Inline staff ${info.project.name} ${Date.now()}`;
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByLabel('Transaction type').selectOption('staff_payment');
  const staffSelect = page.getByRole('combobox', { name: 'Staff member', exact: true });
  if ((await staffSelect.locator('option').count()) === 2)
    await expect(staffSelect).toHaveValue('new');
  else await staffSelect.selectOption('new');
  await page.getByLabel('Staff name', { exact: true }).fill(name);
  await page
    .getByLabel('Staff description (optional)', { exact: true })
    .fill('Driver and delivery assistant');
  await page.getByLabel('Business purpose / description').fill('Daily staff payment');
  await page.getByLabel('Gross pay', { exact: true }).fill('40.00');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Staff payment breakdown' })).toBeVisible();
  await page.goto('/people');
  const person = page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) });
  await expect(person).toHaveCount(1);
  await expect(
    person.getByRole('cell', { name: 'Driver and delivery assistant', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Staff identifier')).toHaveCount(0);
  await page.goto('/transactions/new');
  await page.getByLabel('Transaction type').selectOption('staff_payment');
  await page
    .getByRole('combobox', { name: 'Staff member', exact: true })
    .selectOption({ label: `${name} · Driver and delivery assistant` });
  await page.getByLabel('Business purpose / description').fill('Second payment to existing person');
  await page.getByLabel('Gross pay', { exact: true }).fill('10.00');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto('/people');
  await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(1);
});

test('sign in, post expense with receipt, record staff payment, report and export', async ({
  page,
}, info) => {
  test.skip(
    real && (!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD),
    'Set E2E_EMAIL and E2E_PASSWORD for a disposable test business on a non-production database.',
  );
  if (real && process.env.E2E_ORG_ID)
    await page.context().addCookies([
      {
        name: 'sjss-org',
        value: process.env.E2E_ORG_ID,
        url: 'http://127.0.0.1:3210',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
  const ref = `SMOKE-${info.project.name}-${Date.now()}`;
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email address').fill(process.env.E2E_EMAIL ?? 'owner@example.test');
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.E2E_PASSWORD ?? 'test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/transactions/new');
  await page
    .getByLabel('Payee / customer', { exact: true })
    .fill(`Smoke supplier ${info.project.name}`);
  await page.getByLabel('Business purpose / description').fill('Receipt smoke test supplies');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '5000 · Supplies and purchases (expense)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('12.34');
  await page.getByLabel('Reference number').fill(ref);
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Test receipt - no real financial data');
  await page.locator('input[name="receipt"]').setInputFiles({
    name: 'test-receipt.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(
    page.getByRole('heading', { name: `Smoke supplier ${info.project.name}` }),
  ).toBeVisible();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /test-receipt.pdf/ })).toBeVisible();
  const receipt = await page.request.get(
    (await page.getByRole('link', { name: /test-receipt.pdf/ }).getAttribute('href')) ?? '',
  );
  expect(receipt.status()).toBe(200);
  expect((await receipt.body()).subarray(0, 4).toString()).toBe('%PDF');
  await page.screenshot({
    path: `test-results/transaction-${info.project.name}.png`,
    fullPage: true,
  });
  await page.goto('/transactions');
  await page.getByRole('textbox', { name: 'Search transactions' }).fill(ref);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(
    page.getByRole('link', { name: `Smoke supplier ${info.project.name}`, exact: true }),
  ).toBeVisible();
  await page.goto('/people');
  await page.getByLabel('Staff name', { exact: true }).fill(`Test staff ${ref}`);
  await page.getByRole('textbox', { name: /^Description/ }).fill(`Driver ${ref}`);
  await page.getByRole('button', { name: 'Add staff member', exact: true }).click();
  await expect(page.getByRole('cell', { name: `Test staff ${ref}`, exact: true })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByLabel('Transaction type').selectOption('staff_payment');
  await page
    .getByRole('combobox', { name: /^Staff member/ })
    .selectOption({ label: `Test staff ${ref} · Driver ${ref}` });
  await page.getByLabel('Business purpose / description').fill('Staff payment smoke test');
  await page.getByLabel('Gross pay', { exact: true }).fill('50.00');
  await page.getByLabel('Reference number').fill(`${ref}-PAY`);
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByRole('heading', { name: 'Staff payment breakdown' })).toBeVisible();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Monthly expenses', exact: true })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'Supplies and purchases', exact: true }),
  ).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  const bytes = await readFile(file!);
  expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
  const csvPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'CSV', exact: true }).click();
  const csv = await csvPromise;
  expect(await readFile((await csv.path())!, 'utf8')).toContain('Monthly expenses');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await expect(page.locator('.recharts-surface')).toHaveCount(3);
  await page.screenshot({
    path: `test-results/dashboard-${info.project.name}.png`,
    fullPage: true,
    caret: 'initial',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('edit a draft, post an adjustment, reconcile and reverse with history', async ({
  page,
}, info) => {
  test.skip(real, 'The extended correction test is isolated from hosted books.');
  const ref = `CORRECT-${info.project.name}-${Date.now()}`;
  page.on('dialog', (dialog) =>
    dialog.accept(dialog.type() === 'prompt' ? 'Wrong bank match' : undefined),
  );
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByLabel('Payee / customer', { exact: true }).fill(ref);
  await page.getByLabel('Business purpose / description').fill('Reconciliation test purchase');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '5000 · Supplies and purchases (expense)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('20.00');
  await page.getByLabel('Reference number').fill(ref);
  const date = await page.getByLabel('Transaction / pay date').inputValue();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Edit draft', exact: true })).toBeVisible();
  const sourceUrl = page.url();
  await page.getByRole('link', { name: 'Edit draft', exact: true }).click();
  await page.getByLabel('Amount 1', { exact: true }).fill('20.10');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByLabel('Transaction type').selectOption('adjustment');
  await page.getByLabel('Business purpose / description').fill('Reviewed opening cash balance');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '1000 · Cash on hand (asset)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('100.00');
  await page.getByRole('button', { name: 'Add another item' }).click();
  await page
    .getByRole('combobox', { name: 'Account 2', exact: true })
    .selectOption({ label: '3000 · Owner capital (equity)' });
  await page.getByLabel('Amount 2', { exact: true }).fill('100.00');
  await page.getByRole('combobox', { name: 'Side', exact: true }).nth(1).selectOption('credit');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto('/reconcile');
  await expect(page.getByLabel('Statement CSV')).toBeEnabled();
  await page.getByLabel('Statement CSV').setInputFiles({
    name: 'statement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `Date,Description,Amount,Reference\n${date},Bank import ${ref},-20.10,${ref}\n`,
    ),
  });
  await page.getByRole('button', { name: 'Preview and validate' }).click();
  await page.getByRole('button', { name: 'Import validated statement' }).click();
  await expect(
    page.getByText('Imported 1 lines; skipped 0 likely duplicates.', { exact: true }),
  ).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: `Bank import ${ref}` });
  await row.getByRole('button', { name: 'Match', exact: true }).click();
  await expect(row.getByText('Reconciled', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Unmatch', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Match', exact: true })).toBeVisible();
  await page.goto(sourceUrl);
  await page.getByText('Reverse this posted entry', { exact: true }).click();
  await page.getByLabel('Reason', { exact: true }).fill('Wrong purchase; replace later');
  await page.getByRole('button', { name: 'Reverse entry', exact: true }).click();
  await expect(page.getByText('Reversal', { exact: true })).toBeVisible();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
});

test('track concurrent projects and export only the selected project', async ({ page }, info) => {
  test.skip(real, 'Uses disposable project accounting data.');
  const suffix = `${info.project.name}-${Date.now()}`,
    nameA = `Project A ${suffix}`,
    nameB = `Project B ${suffix}`;
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('new');
  await page.getByLabel('New project name', { exact: true }).fill(nameA);
  await page.getByLabel('Project description (optional)', { exact: true }).fill('Renovation work');
  await page.getByLabel('Payee / customer', { exact: true }).fill(`Vendor A ${suffix}`);
  await page.getByLabel('Business purpose / description').fill('Project A supplies');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '5000 · Supplies and purchases (expense)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('12.34');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  const href = await page.getByRole('link', { name: nameA, exact: true }).getAttribute('href');
  expect(href).toMatch(/\/projects\//);
  const idA = href!.split('/').at(-1)!;
  await page.goto(`/transactions/new?project=${idA}`);
  await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue(idA);
  await page.getByLabel('Transaction type').selectOption('income');
  await page.getByLabel('Payee / customer', { exact: true }).fill(`Client A ${suffix}`);
  await page.getByLabel('Business purpose / description').fill('Project A customer receipt');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '4000 · Sales and services (income)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('200.00');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto('/projects');
  await page.getByLabel('Project name', { exact: true }).fill(nameB);
  await page.getByRole('textbox', { name: /^Project description/ }).fill('Second concurrent job');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: nameB, exact: true })).toBeVisible();
  await page.goto('/transactions/new');
  await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption({ label: nameB });
  await page.getByLabel('Payee / customer', { exact: true }).fill(`Vendor B ${suffix}`);
  await page.getByLabel('Business purpose / description').fill('Project B supplies');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '5000 · Supplies and purchases (expense)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('99.00');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto(`/projects/${idA}`);
  await expect(page.getByRole('heading', { name: nameA, exact: true })).toBeVisible();
  await expect(
    page
      .locator('article.metric')
      .filter({ has: page.getByText('Expenses', { exact: true }) })
      .locator('strong'),
  ).toHaveText('MYR 12.34');
  await expect(
    page
      .locator('article.metric')
      .filter({ has: page.getByText('Income', { exact: true }) })
      .locator('strong'),
  ).toHaveText('MYR 200.00');
  await expect(page.getByRole('link', { name: `Vendor B ${suffix}`, exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Expense breakdown & PDF', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue(idA);
  await expect(
    page.locator('.report-totals > div').filter({ hasText: 'Expense total' }).locator('dd'),
  ).toHaveText('MYR 12.34');
  await expect(page.getByRole('cell', { name: `Vendor B ${suffix}`, exact: true })).toHaveCount(0);
  const csvPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'CSV', exact: true }).click();
  const exported = await csvPromise;
  const text = await readFile((await exported.path())!, 'utf8');
  expect(text).toContain(nameA);
  expect(text).not.toContain(`Vendor B ${suffix}`);
  const pdfPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF', exact: true }).click();
  const pdf = await pdfPromise;
  expect(
    (await PDFDocument.load(await readFile((await pdf.path())!))).getPageCount(),
  ).toBeGreaterThan(0);
  await page.goto(`/?project=${idA}`);
  await expect(
    page
      .locator('article.metric')
      .filter({ has: page.getByText('Expenses', { exact: true }) })
      .locator('strong'),
  ).toHaveText('MYR 12.34');
  await expect(page.locator('.recharts-surface')).toHaveCount(3);
  await page.screenshot({
    path: `test-results/project-dashboard-${info.project.name}.png`,
    fullPage: true,
    caret: 'initial',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.goto(`/projects/${idA}`);
  await page.getByText('Edit project or archive/reopen it', { exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Project status', exact: true })
    .selectOption('archived');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect(page.getByText('archived', { exact: true })).toBeVisible();
  await page.goto(`/transactions/new?project=${idA}`);
  await expect(
    page.getByRole('heading', { name: 'Project unavailable for new entries' }),
  ).toBeVisible();
});

/** Reads the newest emailed link of a kind from the dev outbox written by lib/server/mail.ts. */
async function emailedLink(to: string, subject: RegExp) {
  let link = '';
  await expect
    .poll(async () => {
      const lines = (await readFile('.e2e-outbox.jsonl', 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { to: string; subject: string; link: string })
        .filter((m) => m.to === to && subject.test(m.subject));
      link = lines.at(-1)?.link ?? '';
      return link;
    })
    .toContain('token=');
  return link;
}

test('sign up, confirm email, reset a forgotten password, and reject the old one', async ({
  page,
}, info) => {
  test.skip(real, 'Creates sign-ins; runs only against the disposable test database.');
  const email = `new-${info.project.name}-${Date.now()}@example.test`;
  await page.goto('/login');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('first-password-1234');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/Check your email for a confirmation link/)).toBeVisible();

  // Signing in before confirming is refused and sends a fresh link.
  // (React clears a form after its action runs, so the details are typed again.)
  await page.getByRole('button', { name: 'Already have an account? Sign in' }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('first-password-1234');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByText(/Confirm your email address first/)).toBeVisible();

  // Opening the link alone changes nothing; the button confirms and signs in.
  await page.goto(await emailedLink(email, /Confirm/));
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByRole('heading', { name: 'Your business, your books.' })).toBeVisible();

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  // Wait for the new page; the login page also has an "Email address" field.
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a reset link' }).click();
  await expect(page.getByText(/If that email has an account/)).toBeVisible();
  const resetLink = await emailedLink(email, /Reset/);
  await page.goto(resetLink);
  await page.getByLabel('New password', { exact: true }).fill('second-password-5678');
  await page.getByLabel('Repeat new password').fill('second-password-5678');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('heading', { name: 'Your business, your books.' })).toBeVisible();

  // Reset links are single-use.
  await page.context().clearCookies();
  await page.goto(resetLink);
  await page.getByLabel('New password', { exact: true }).fill('third-password-9012');
  await page.getByLabel('Repeat new password').fill('third-password-9012');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByText(/invalid or has expired/)).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('first-password-1234');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByText('Incorrect email or password.')).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('second-password-5678');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'Your business, your books.' })).toBeVisible();

  // A new person sees how to join an existing business instead of making their own.
  await expect(page.getByRole('heading', { name: 'Ask the owner to add you' })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();

  // The owner adds them by email; an unknown email is explained, not silently ignored.
  page.on('dialog', (dialog) => dialog.accept());
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/settings');
  const who = page.getByLabel('Their email address (or user ID)');
  await who.fill('nobody-here@example.test');
  await page.getByRole('button', { name: 'Set member access' }).click();
  await expect(page.getByText(/No confirmed account uses nobody-here@example.test/)).toBeVisible();
  await who.fill(email.toUpperCase());
  await page.getByRole('combobox', { name: 'Role' }).selectOption('staff');
  await page.getByRole('button', { name: 'Set member access' }).click();
  await expect(page.getByRole('cell', { name: new RegExp(email) })).toBeVisible();

  // Next time they sign in, they are inside the owner's business.
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('second-password-5678');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('link', { name: 'Add transaction' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ask the owner to add you' })).toHaveCount(0);
});

test('attach quotation PDFs to a project and to each extra-work quote', async ({ page }, info) => {
  test.skip(real, 'Uses disposable project data.');
  page.on('dialog', (dialog) => dialog.accept());
  const name = `PDF job ${info.project.name}-${Date.now()}`;
  const pdf = (filename: string) => ({
    name: filename,
    mimeType: 'application/pdf',
    buffer: Buffer.from(`%PDF-1.4\n% ${filename}\n`),
  });
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();

  // The PDF can go in with the project and its first quoted price.
  await page.goto('/projects');
  await page.getByLabel('Project name', { exact: true }).fill(name);
  await page.getByLabel('Quoted price (optional)').fill('10000');
  await page.getByLabel('Quotation PDF (optional)').setInputFiles(pdf('Q-001.pdf'));
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByText('Quotation file attached.')).toBeVisible();
  const card = page.locator('article.project-card').filter({ hasText: name });
  await expect(card.getByRole('link', { name: 'Quotation files (1)' })).toBeVisible();
  await card.getByRole('link', { name: 'Open project' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const first = page.getByRole('row').filter({ hasText: 'Original quotation' });
  const link = first.getByRole('link', { name: 'Q-001.pdf' });
  await expect(link).toBeVisible();
  const served = await page.request.get((await link.getAttribute('href'))!);
  expect(served.status()).toBe(200);
  expect(served.headers()['content-type']).toBe('application/pdf');
  expect(served.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
  expect((await served.body()).toString()).toContain('Q-001.pdf');

  // An extra-work quote gets its own PDF, from the add form.
  await page.getByText('Add quotation for extra work').click();
  await page.locator('details.add-quote').getByLabel('Quoted amount').fill('2500');
  await page.getByLabel('What it covers (optional)').fill('Extra tiling');
  await page
    .locator('details.add-quote')
    .getByLabel('Quotation PDF (optional)')
    .setInputFiles(pdf('Q-002.pdf'));
  await page.getByRole('button', { name: 'Add quotation' }).click();
  const extra = page.getByRole('row').filter({ hasText: 'Extra tiling' });
  await expect(extra.getByRole('link', { name: 'Q-002.pdf' })).toBeVisible();

  // An existing quotation can take another file, and a wrong one can be removed.
  await first
    .getByLabel(/Attach a file to Original quotation/)
    .setInputFiles(pdf('Q-001 revised.pdf'));
  await expect(first.getByRole('link', { name: 'Q-001 revised.pdf' })).toBeVisible();
  await first
    .locator('.quote-file')
    .filter({ hasText: 'Q-001.pdf' })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(first.getByRole('link', { name: 'Q-001.pdf', exact: true })).toHaveCount(0);
  await expect(first.getByRole('link', { name: 'Q-001 revised.pdf' })).toBeVisible();
  await page.goto('/projects');
  await expect(
    page
      .locator('article.project-card')
      .filter({ hasText: name })
      .getByRole('link', { name: 'Quotation files (2)' }),
  ).toBeVisible();
});

test('protected pages and receipts require a session', async ({ page }) => {
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login/);
  const receipt = await page.request.get('/api/receipts/00000000-0000-4000-8000-000000000000');
  expect(receipt.status()).toBe(401);
  const quotation = await page.request.get('/api/quotations/00000000-0000-4000-8000-000000000000');
  expect(quotation.status()).toBe(401);
});

test('record a receipt with several items and no payee or description', async ({ page }) => {
  test.skip(real, 'Uses disposable accounting data.');
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  await page.goto('/transactions/new');
  const item = `Cement ${Date.now()}`;
  await page.getByLabel('Item 1', { exact: true }).fill(item);
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '5000 · Supplies and purchases (expense)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('10.00');
  await page.getByRole('button', { name: 'Add another item' }).click();
  // The new line starts with the previous line's category.
  await expect(page.getByRole('combobox', { name: 'Account 2', exact: true })).toHaveValue(
    await page.getByRole('combobox', { name: 'Account 1', exact: true }).inputValue(),
  );
  await page.getByLabel('Item 2', { exact: true }).fill('Sand');
  await page.getByLabel('Amount 2', { exact: true }).fill('5.50');
  await expect(page.getByText('Receipt total (2 items)')).toBeVisible();
  await expect(page.getByText('MYR 15.50')).toBeVisible();
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Items' })).toBeVisible();
  await expect(page.getByRole('cell', { name: item })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Sand', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'MYR 15.50' })).toBeVisible();
  // A blank description falls back to the transaction type.
  await expect(page.getByRole('heading', { name: 'Purchase / expense', level: 1 })).toBeVisible();
});

test('edit a posted entry into the right type, keeping its receipt and project', async ({
  page,
}, info) => {
  test.skip(real, 'Uses disposable accounting data.');
  page.on('dialog', (dialog) => dialog.accept());
  const suffix = `${info.project.name}-${Date.now()}`;
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  // The mistake: a customer's payment recorded as an owner contribution.
  await page.goto('/transactions/new');
  await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('new');
  await page.getByLabel('New project name', { exact: true }).fill(`Edit project ${suffix}`);
  await page.getByLabel('Transaction type').selectOption('contribution');
  await expect(page.getByRole('combobox', { name: 'Account 1', exact: true })).toHaveValue(/.+/);
  await page.getByLabel('Payee / customer', { exact: true }).fill(`Customer ${suffix}`);
  await page.getByLabel('Amount 1', { exact: true }).fill('200.00');
  // A 1×1 PNG receipt.
  await page.locator('input[name="receipt"]').setInputFiles({
    name: 'payment-slip.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  const originalUrl = page.url();
  const projectHref = await page
    .getByRole('link', { name: `Edit project ${suffix}`, exact: true })
    .getAttribute('href');
  // The receipt image is shown on the page and opens in the browser, not as a download.
  const preview = page.getByRole('img', { name: 'Receipt: payment-slip.png' });
  await expect(preview).toBeVisible();
  // Lazy-loaded: wait until the browser has actually decoded the image.
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  const view = await page.request.get((await preview.getAttribute('src')) ?? '');
  expect(view.headers()['content-disposition']).toMatch(/^inline/);
  expect(view.headers()['content-type']).toBe('image/png');

  // The fix: edit it into income.
  await page.getByRole('link', { name: 'Edit entry' }).click();
  await expect(page.getByRole('heading', { name: 'Edit entry' })).toBeVisible();
  await page.getByLabel('Transaction type').selectOption('income');
  await expect(page.getByLabel('Amount 1', { exact: true })).toHaveValue('200.00');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '4000 · Sales and services (income)' });
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  expect(page.url()).not.toBe(originalUrl);
  await expect(page.getByText(/^income ·|· income ·/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Receipt: payment-slip.png' })).toBeVisible();

  // The original is cancelled and points to its replacement.
  await page.goto(originalUrl);
  await expect(page.getByText('Reversal', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'View the corrected entry' }).click();
  await expect(page.getByRole('link', { name: 'Edit entry' })).toBeVisible();

  // Project totals now count it as income, exactly once.
  await page.goto(projectHref!);
  const income = page.locator('article').filter({ hasText: 'Income' });
  await expect(income).toContainText('MYR 200.00');
  await expect(page.getByRole('link', { name: 'View' }).first()).toBeVisible();
  // Each row links straight to its edit form.
  await page.getByRole('link', { name: `Edit Customer ${suffix}` }).click();
  await expect(page.getByRole('heading', { name: 'Edit entry' })).toBeVisible();
  await page.goto('/transactions');
  await expect(page.getByRole('link', { name: `Edit Customer ${suffix}` })).toBeVisible();
});

test('quoted price plus extra-work quotes, less customer payments, gives the balance to collect', async ({
  page,
}, info) => {
  test.skip(real, 'Uses disposable project data.');
  page.on('dialog', (dialog) => dialog.accept());
  const name = `Quoted job ${info.project.name}-${Date.now()}`;
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  const metric = (label: string) =>
    page.locator('#quotations article.metric').filter({ hasText: label }).locator('strong');

  // The first quotation is entered with the project.
  await page.goto('/projects');
  await page.getByLabel('Project name', { exact: true }).fill(name);
  await page.getByLabel('Quoted price (optional)').fill('20,000');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await page
    .locator('article.project-card')
    .filter({ hasText: name })
    .getByRole('link', { name: 'Open project' })
    .click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(metric('Total quoted')).toHaveText('MYR 20,000.00');
  await expect(metric('Balance to collect')).toHaveText('MYR 20,000.00');
  await expect(page.getByRole('cell', { name: 'Original quotation' })).toBeVisible();

  // Extra work is quoted later and adds to the total.
  await page.getByText('Add quotation for extra work').click();
  await page.locator('details.add-quote').getByLabel('Quoted amount').fill('3500.50');
  await page.getByLabel('What it covers (optional)').fill('Extra wiring');
  await page.getByLabel('Quote number (optional)').fill('Q-002');
  await page.getByRole('button', { name: 'Add quotation' }).click();
  await expect(metric('Total quoted')).toHaveText('MYR 23,500.50');
  await expect(page.getByRole('cell', { name: /Extra wiring/ })).toBeVisible();

  // The customer pays part of it.
  const projectUrl = page.url();
  const id = projectUrl.split('/').at(-1)!.split('?')[0];
  await page.goto(`/transactions/new?project=${id}`);
  await page.getByLabel('Transaction type').selectOption('income');
  await page.getByLabel('Payee / customer', { exact: true }).fill('Customer');
  await page
    .getByRole('combobox', { name: 'Account 1', exact: true })
    .selectOption({ label: '4000 · Sales and services (income)' });
  await page.getByLabel('Amount 1', { exact: true }).fill('20000.00');
  await page.getByRole('button', { name: 'Save & post' }).click();
  await expect(page.getByText('Original', { exact: true })).toBeVisible();
  await page.goto(projectUrl);
  await expect(metric('Paid by customer')).toHaveText('MYR 20,000.00');
  await expect(metric('Balance to collect')).toHaveText('MYR 3,500.50');
  // The quotation table ends with the total, what was paid, and what remains.
  const foot = page.locator('.quote-table tfoot');
  await expect(foot.getByRole('row').nth(0)).toContainText('MYR 23,500.50');
  await expect(foot.getByRole('row').nth(1)).toContainText('− MYR 20,000.00');
  await expect(foot.getByRole('row').nth(2)).toContainText('Remaining to be paid');
  await expect(foot.getByRole('row').nth(2)).toContainText('MYR 3,500.50');

  // A quotation can be corrected, and the balance follows.
  const row = page.getByRole('row').filter({ hasText: 'Extra wiring' });
  await row.getByText('Change').click();
  await row.getByLabel('Quoted amount').fill('4000');
  await row.getByRole('button', { name: 'Save quotation' }).click();
  await expect(metric('Balance to collect')).toHaveText('MYR 4,000.00');
  await page.goto('/projects');
  await expect(page.locator('article.project-card').filter({ hasText: name })).toContainText(
    'MYR 4,000.00',
  );

  // Removing it brings the total back to the first quote; the customer has now paid in full.
  await page.goto(projectUrl);
  const again = page.getByRole('row').filter({ hasText: 'Extra wiring' });
  await again.getByText('Change').click();
  await again.getByRole('button', { name: 'Remove this quotation' }).click();
  await expect(metric('Total quoted')).toHaveText('MYR 20,000.00');
  await expect(metric('Balance to collect')).toHaveText('MYR 0.00');
  await expect(page.getByText('Fully paid')).toBeVisible();
});

test('delete an entry posted under the wrong project and get the totals back', async ({
  page,
}, info) => {
  test.skip(real, 'Uses disposable project data.');
  page.on('dialog', (dialog) => dialog.accept());
  const suffix = `${info.project.name}-${Date.now()}`;
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  const expenses = () =>
    page
      .locator('article.metric')
      .filter({ has: page.getByText('Expenses', { exact: true }) })
      .locator('strong');

  // A correct expense, then a mistaken one in the same project.
  for (const [payee, amount] of [
    [`Right ${suffix}`, '40.00'],
    [`Wrong ${suffix}`, '75.25'],
  ]) {
    await page.goto('/transactions/new');
    if (payee.startsWith('Right')) {
      await page.getByRole('combobox', { name: 'Project', exact: true }).selectOption('new');
      await page.getByLabel('New project name', { exact: true }).fill(`Delete job ${suffix}`);
    } else {
      await page
        .getByRole('combobox', { name: 'Project', exact: true })
        .selectOption({ label: `Delete job ${suffix}` });
    }
    await page.getByLabel('Payee / customer', { exact: true }).fill(payee);
    await page
      .getByRole('combobox', { name: 'Account 1', exact: true })
      .selectOption({ label: '5000 · Supplies and purchases (expense)' });
    await page.getByLabel('Amount 1', { exact: true }).fill(amount);
    await page.getByRole('button', { name: 'Save & post' }).click();
    await expect(page.getByText('Original', { exact: true })).toBeVisible();
  }
  await page.getByRole('link', { name: `Delete job ${suffix}`, exact: true }).click();
  await expect(expenses()).toHaveText('MYR 115.25');

  // Delete the mistake straight from the project's list.
  await page.getByRole('button', { name: `Delete Wrong ${suffix}` }).click();
  await expect(page.getByRole('link', { name: `Wrong ${suffix}`, exact: true })).toHaveCount(0);
  await expect(expenses()).toHaveText('MYR 40.00');
  await expect(page.getByRole('link', { name: `Right ${suffix}`, exact: true })).toBeVisible();

  // It is gone from the transactions list, and its own page says what happened.
  await page.goto(`/transactions?q=${encodeURIComponent(suffix)}`);
  await expect(page.getByRole('link', { name: `Right ${suffix}`, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: `Wrong ${suffix}`, exact: true })).toHaveCount(0);

  // A posted entry can also be deleted from its own page, with a reason.
  await page.getByRole('link', { name: `Right ${suffix}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: `Right ${suffix}`, exact: true })).toBeVisible();
  const url = page.url();
  await page.getByText('Delete this entry').click();
  await page.getByLabel('Reason (optional)').fill('Duplicate');
  await page.getByRole('button', { name: 'Delete entry' }).click();
  await expect(expenses()).toHaveText('MYR 0.00');
  await page.goto(url);
  await expect(page.getByText(/This entry was deleted on .*\(Duplicate\)/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit entry' })).toHaveCount(0);
});
