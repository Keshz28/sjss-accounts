# SJSS Accounts

A working Next.js/TypeScript bookkeeping application for daily purchases, receipts, staff payments, and monthly reports. Supabase supplies authentication, Postgres, and private document storage. Designed for Vercel’s Node.js runtime.

Business preferences confirmed for this implementation: **Malaysia, MYR, Asia/Kuala_Lumpur, cash-basis reporting**, with cash and online/bank-transfer payment methods. Statutory payroll, customer invoicing, tax setup, and inventory are deferred at the owner’s request. New organizations still require their owner to review the settings; nothing is jurisdiction-certified.

## Run locally

Requires Node.js 22 or newer and npm. Node 24 was used for validation.

```sh
npm ci
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
npm run dev
```

Open http://localhost:3000. With no Supabase configuration the app shows an honest setup screen, not fictitious financial balances. After configuring the database below, create an account, confirm the email, sign in, and create your business workspace. Review the business settings before posting real records.

For a local production build:

```sh
npm run build
npm start
```

JavaScript is required for entry forms. Client-handled forms stay disabled until their handlers are attached, and never submit financial details through URL query strings.

## Supabase setup

Use a **new or explicitly dedicated project** for this schema. Do not run the initial migration over unrelated tables with the same names. The pinned Supabase CLI is version 3; its remote-target syntax differs from older tutorials. Run `npx supabase <command> --help` before adapting commands.

### Hosted project

1. Create a Supabase project in your chosen region. Retain the database password in your password manager.
2. Authenticate the CLI and link the intended project:

   ```sh
   npx supabase login
   npx supabase link YOUR_PROJECT_REF
   npx supabase db push --remote --dry-run
   npx supabase db push --remote
   npx supabase db advisors --remote --type all
   ```

3. Alternatively, execute **every** file in `supabase/migrations/` in filename order (currently `20261103140511_accounting_foundation.sql`, `20261104125304_staff_descriptions_and_inline_creation.sql`, then `20261104155209_project_accounting.sql`) in the project’s SQL editor on an empty application schema. Prefer the CLI so migration history is tracked. Do not subsequently reapply the same migrations through another route without reconciling migration history.
4. The migration creates all tables, indexes, constraints, RPCs, RLS policies, and the private `receipts` bucket. **Keep the `private` schema out of the Data API’s exposed schemas.** Expose `public`; retain normal Supabase-managed schemas. No `service_role` key is used by this application.
5. In Supabase Authentication, enable email/password sign-in, email confirmation, and a minimum password length of 12. Configure production SMTP before inviting real users. Set the Site URL to the application’s exact origin and allow its `/auth/confirm` URL. Add the localhost confirmation URL for development.
6. In the signup confirmation email template, use the token-hash flow handled by this app:

   ```html
   <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email"
     >Confirm your email</a
   >
   ```

7. Copy the project API URL and **publishable** key into `.env.local`. Use the correct project for each environment. Never put a database password or secret/service-role key in a `NEXT_PUBLIC_*` variable.
8. Sign up and create the organization through the app. The initial chart of accounts is created atomically with the organization and its owner membership. Creating a Supabase Auth user alone does not create a business.
9. Run the real-provider browser checks on a **disposable test business**, not production books, before accepting real records. Review Supabase’s security/performance advisors and confirm the bucket is private in the hosted project.

### Local Supabase (Docker required)

```sh
npx supabase start
npx supabase db push
```

Use the local API URL and public key printed by the CLI. Use the local mail inbox for confirmation emails. `supabase/config.toml` includes local auth defaults. `supabase/seed.sql` intentionally inserts no sample transactions. Never use `db reset` on a database with records you need to retain.

This development environment had no Docker engine or configured hosted credentials, so the hosted/local Supabase service stack was not exercised here. The SQL migration was executed and tested with real Postgres behavior through PGlite; browser tests use a clearly isolated test adapter described below.

## Environment variables

`.env.example` contains names only. `.env.local` and all other private environment files are ignored.

| Name                                   | Purpose                                                                                                                     |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Required Supabase project API URL.                                                                                          |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required public/publishable client key. RLS is the data security boundary.                                                  |
| `E2E_USE_REAL_SUPABASE`                | Set to `1` only to run browser tests against your configured disposable Supabase project.                                   |
| `E2E_EMAIL`, `E2E_PASSWORD`            | Test-only login for a confirmed owner with an existing disposable organization. Never configure these on Vercel production. |
| `E2E_ORG_ID`                           | Optional existing test organization UUID; otherwise the test user’s default membership is used.                             |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`  | Optional local Chrome executable when Playwright’s bundled browser is unavailable.                                          |

## What is implemented

- Responsive dashboard, income/expense and cash-balance trends, expense categories, exact currency formatting, accessible chart tables, empty states, and data-quality reminders.
- Income, purchases/expenses, manual staff payments, transfers, owner contributions/drawings, supplier refunds, customer cash refunds, unpaid vendor bills, full bill settlements, and manual adjusting journals.
- Split accounts, informational tax fields, references, notes/tags, safe payment-account preferences, drafts, posting confirmation, searchable/filterable transaction lists, and 20-row pages.
- Private PDF/PNG/JPEG receipt uploads up to 3 MB, file signatures checked by the server, UUID object names, receipt flags, later attachments, and authenticated downloads.
- Configurable chart of accounts, contact/vendor directory, restricted staff directory with free-text descriptions, staff creation directly in the payment form, a payment register, and per-member access management including revocation.
- Immutable posted journals, dated reversal and replacement workflow, audit events, optimistic draft versions, duplicate-reference checks, and optional month locks with audited reopening.
- CSV statement column mapping, signed amounts, date-format selection, preview, duplicate detection, exact-amount manual matching, audited unmatching, and visible movement differences. Statement imports never post ledger entries.
- Monthly expenses grouped by account/payee/payment method, prior-month comparison, profit and loss, balance sheet, cash movement, trial balance, general ledger, journals, expense details with source links, reconciliation summary and unmatched lines, vendor-bill aging, and restricted staff summaries.
- Shared filters and calculations for screen, dashboard, PDF, and CSV reports. PDFs embed a font, paginate rows, repeat headings, and show business/period/currency/generation time/filters/totals/page numbers. CSV exports quote data and neutralize spreadsheet formulas.

## Project accounting

Use **Projects** to create multiple active projects, open a project's overview, and add its income/expenses/staff payments. A new project can also be entered directly in the transaction form. The project is created atomically with the draft, so a failed save does not leave a project behind.

Project views include date filters, income, expenses, net result, allocated cash movement, transaction details, receipts, reports, charts, and PDF/CSV exports. Choose **All projects** for the whole business or **General / business-wide** for entries without a project. Existing records remain General; they are never retroactively assigned to a project.

Projects share the business's MYR currency, chart of accounts, bank/cash accounts, and membership permissions. Project cash figures are allocated ledger movements, not independent bank account balances. Every transaction belongs to at most one project. If a payment spans projects, a reviewed allocation workflow is needed; there is no automatic multi-project split or bank-match allocation.

Archive a finished project to prevent new entries, and reopen it when further work is needed. Its earlier records and reports remain available. Project names/descriptions/status changes are audited. Posted project assignments cannot be edited: correct them by reversal and replacement. Bill settlements must use the original bill's project, and reversal journals retain their source project's identity.

Project creation/editing requires owner, admin, or bookkeeper access. Staff can select an existing project for their own expense drafts but cannot create/manage projects or view project financial summaries. Existing staff-payment privacy restrictions continue to apply.

## Accounting conventions and limits

See [docs/ACCOUNTING.md](docs/ACCOUNTING.md) for examples and reporting rules.

All money is integer minor units (`bigint` in Postgres; `BigInt` in the domain). There is no floating-point accounting arithmetic. Individual line and transaction amounts are capped at 999,999,999,999 minor units so JSON transport remains exact. Aggregations use `BigInt`. Only chart coordinates convert exact amounts to JavaScript numbers. The configured ISO currency’s precision is used, and extra fractional digits are rejected rather than silently rounded.

The database recomputes totals from stored source splits or the staff-payment breakdown. It constructs journal lines itself. Client-submitted totals and journal previews are never trusted. Posting, reversals, and audit writes happen in a single RPC/database transaction. Deferred balance constraints also reject incomplete journals. Operations lock the organization row, giving a simple, dependable serialization boundary for small-business posting and period closing.

Important boundaries:

- Single base currency per business; no FX rates, currency conversion, or multicurrency settlement. Currency/precision cannot change after a transaction exists.
- Cash reporting is the default; accrual views are available. Balance sheet and trial balance always use the complete accrual ledger as of the selected date. Dimension filters are intentionally restricted on whole-ledger/as-of reports.
- Bills support **full settlement**, with a required original-bill link. Partial allocation, unpaid vendor credit notes, customer invoice issuance, and accounts-receivable aging are not enabled.
- Included tax is informational. Split totals already include it. There is no automatic SST rate, tax receivable/recoverability decision, or filing.
- Staff payments are manual. No EPF/KWSP, SOCSO/PERKESO, EIS/SIP, PCB/MTD calculation, filing, or compliant payslip claim. Those features were explicitly deferred. Deductions/employer contributions can be recorded manually, but automatic statutory liability remittance allocation is not implemented; leave them at zero for the simple payment workflow.
- Capital assets are distinguished from expenses. There is no asset register, automatic depreciation, inventory costing, budgets, or automatic financial-year closing.
- The cash report is explicitly a **cash movement report**, not a standards-certified cash flow statement. Statement comparisons show movements, not an independently verified opening/closing bank balance.
- Current PDF font covers Latin text, including Malay. Unsupported script characters cause a clear export error rather than silent loss; CSV preserves Unicode. Add an appropriately licensed Noto font and regression tests before relying on PDF output in another script.
- Transactions are paginated in the rendered list; the MVP reads a consistent tenant snapshot through one SQL statement. This prevents API row-limit truncation and inconsistent multi-query reports, but it is intended for small-business volumes. Move long histories to SQL aggregate reports and cursor-based queries before very large imports. Imports are capped at 1,000 rows per batch, charts at 120 months, audit UI at the latest 100 events (full history remains in Postgres).
- No automatic retention deletion. The optional retention setting is a review interval, not a legal requirement or a purge scheduler. Receipt files and financial history require an authorized operational retention process.
- Account/contact/staff creation is available; editing/deactivation and ownership transfer require a future audited management workflow. Owner membership cannot be demoted or removed in the app.
- Password reset/MFA management, automated malware scanning, operational alerting, and a complete downloadable database backup are deployment/operations work, not claimed as implemented UI features.

## Security model

Every tenant-owned public table has RLS enabled and explicit read grants. Direct authenticated writes to financial tables are revoked. Composite foreign keys enforce `(org_id, id)` ownership across references. The public command wrapper is `SECURITY INVOKER`; its intentionally privileged implementation lives in the unexposed `private` schema, with a fixed empty search path, explicit `auth.uid()`/live membership checks, role checks for each operation, and narrowly granted execution. Anonymous callers cannot execute the command or snapshot functions.

| Role       | Access                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| Owner      | All records/settings, membership grants/revocation, payroll detail, period locks, audit.                            |
| Admin      | All financial/staff data and settings, period locks and audit; cannot manage membership.                            |
| Bookkeeper | Financial records, contacts, reports, statements; staff/payment detail only with explicit staff-payment permission. |
| Staff      | Own expense drafts and their documents only; cannot post or read financial reports/journals/staff records.          |

Account-level wage totals remain visible to bookkeepers so the financial statements balance. Staff identities, register breakdowns, source descriptions, and documents are separately restricted. Payroll journal descriptions are sanitized to “Staff payment”. Authorization is not based on editable user metadata. Removing membership takes effect on database reads immediately, even with an existing auth token.

Supabase session cookies are refreshed in `proxy.ts`, and protected pages/actions verify the user with `getUser()`. Sensitive responses use `private, no-store`; do not add ISR or CDN caching to them. Next.js provides same-origin checks for Server Actions; all payloads are schema-validated again on the server. Private Storage policies check the tenant and source transaction on both upload and read. Files have no public URLs or overwrite/delete policy. Downloads are proxied through an authenticated route with attachment disposition and `nosniff`.

Storage upload and source-document registration cannot form one transaction across services. A linking failure leaves an unused private object and a safe draft; it does not silently post the transaction. See the orphan-file procedure in [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Tests and quality checks

```sh
npm run check           # ESLint, TypeScript, domain/report/Postgres tests
npm run build           # Production Next.js build
npx playwright install chromium
npm run test:e2e        # Isolated desktop and mobile browser smoke tests
```

If you already have Chrome installed and the browser download is blocked:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run test:e2e
```

The normal browser suite starts a loopback-only test adapter (`tests/support/supabase-fixture.mjs`) with disposable in-memory Postgres data and a separate Next dev server. It exercises the real migration, RLS roles, application forms, SSR cookies, posting RPCs, receipt handling, staff payments, report pages, and PDF/CSV downloads. **The adapter is not Supabase Auth/PostgREST/Storage itself and is not imported into the deployed app.** It has no persistence and must never be used for real records.

To additionally verify the actual provider integration, create a disposable Supabase project/business, set the required variables in your shell, then run:

```sh
E2E_USE_REAL_SUPABASE=1 npm run test:e2e
```

This writes test transactions and staff records. It deliberately does not delete posted history. Use a dedicated test user/organization/project. Do not expose test credentials or use a real business for this test.

Tests cover balance enforcement, exact minor units, invalid/zero/negative inputs, reversals, period locks, transaction atomicity, cross-tenant references, anonymous access, private receipt RLS, staff confidentiality, membership revocation, duplicate imports/references, cash/accrual dates, capitalization, historical aging, timezone boundaries, CSV escaping, and PDF pagination. Hosted Supabase email delivery, gateway behavior, and Vercel deployment remain environment-dependent checks.

Next.js was upgraded to 16.4.6 on 2026-12-01 to fix advisories affecting 16.0.0–16.4.4 (the build refuses to run on affected versions). After that upgrade, `npm audit --omit=dev` reported no production dependency vulnerabilities. The full audit reported moderate `minimatch` advisories in the ESLint development-tool dependency chain. Do not apply `npm audit fix --force` blindly: npm’s suggested fix downgrades core lint tooling across major versions. Reassess upstream updates in CI and keep the lockfile pinned.

## Deploy to Vercel

1. Put this directory in your Git repository and import it into Vercel. Select the Next.js preset and a supported Node 22+ runtime. The framework build is `npm run build`; installation is `npm ci`.
2. Apply the Supabase migration to the intended production project and review the security advisor first. Use a separate Supabase project for Preview deployments.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Vercel for the appropriate environment. Never add test passwords or a service-role key. Redeploy after changing public environment variables, which are resolved during the build.
4. Deploy using Vercel’s normal Git deployment. This is a server application, **not** a static export. PDF generation needs the Node runtime and the bundled `public/fonts/NotoSans-Regular.ttf` file.
5. Set the Supabase Auth Site URL and confirmation template to the production origin; allow only intended callback URLs. Confirm SMTP delivery, sign-in, cookie refresh, and sign-out on the deployed domain.
6. Run the smoke workflow in a disposable staging business: expense plus receipt, staff payment, monthly report, PDF/CSV, reversal, period lock, and cross-user access. Confirm previews are protected and are not connected to production books.
7. Configure backups, monitoring, and an owner-approved restore drill before accepting real business records. Deployment does not run migrations or import sample transactions automatically.

No hosted deployment or remote migration is performed merely by running the application. This repository includes all source and setup instructions; selecting and configuring the actual Supabase/Vercel projects is the remaining infrastructure step.

## Backups, exports, and maintenance

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for backup/restore, retention, member access, orphan uploads, and schema maintenance. Reports are useful exports, but CSV/PDF reports are not a full restorable backup. Back up Postgres data, auth configuration, and Storage objects separately, then test restoring their relationships.

## Architecture

```text
app/                       Routes, server-rendered screens, downloads
components/                Responsive forms, tables, charts, navigation
lib/domain/                Exact money, validation, accounting, reports, CSV import
lib/server/                Authenticated services/actions, snapshots, PDF exports
lib/supabase/              SSR client and typed schema contract
supabase/migrations/       Schema, posting engine, RLS, private bucket policies
supabase/seed.sql           Deliberately empty; no production demo money
tests/                    Unit and Postgres integration tests
e2e/                      Desktop/mobile workflow tests
docs/                     Accounting conventions and operations
```

Database-generated transport types can be refreshed with `npx supabase gen types --remote --schema public` into a review file. The application contract in `lib/supabase/database.types.ts` intentionally normalizes monetary JSON numbers into strings at the server boundary; review generated changes before replacing that contract.

Implementation references: [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), and [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying). Malaysian statutory payroll was researched but deliberately not implemented after the scope clarification; future work must verify then-current official KWSP, PERKESO, and HASiL rules and employee eligibility.
