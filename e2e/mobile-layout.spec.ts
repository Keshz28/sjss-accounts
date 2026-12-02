// Every page must fit a phone screen, including when records have long unbroken names.
import { test, expect } from '@playwright/test';
test('no page scrolls sideways on a phone, even with long names', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'Phone layout check.');
  test.skip(process.env.E2E_USE_REAL_DATABASE === '1', 'Creates disposable records.');
  page.on('dialog', (d) => d.accept());
  await page.goto('/login');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-only-password-123');
  await page.getByRole('button', { name: 'Sign in securely' }).click();
  await expect(page.getByRole('heading', { name: 'A little clarity for your day.' })).toBeVisible();
  const long = `Long-name-check-${Date.now()}-with-a-very-long-unbroken-name-for-layout`;
  await page.goto('/people');
  await page.getByLabel('Staff name', { exact: true }).fill(long);
  await page.getByRole('button', { name: 'Add staff member', exact: true }).click();
  await expect(page.getByRole('cell', { name: long, exact: true })).toBeAttached();
  await page.getByLabel('Contact name', { exact: true }).fill(long);
  await page.getByRole('button', { name: 'Add contact', exact: true }).click();
  await expect(page.getByRole('cell', { name: long, exact: true })).toHaveCount(2);
  const bad: string[] = [];
  for (const p of [
    '/',
    '/projects',
    '/transactions',
    '/transactions/new',
    '/reports',
    '/reconcile',
    '/people',
    '/accounts',
    '/settings',
  ]) {
    await page.goto(p);
    await page.waitForLoadState('networkidle');
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 390) bad.push(`${p}=${w}`);
  }
  expect(bad).toEqual([]);
});
