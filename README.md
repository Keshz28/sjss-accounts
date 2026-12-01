# SJSS Accounts

A working Next.js/TypeScript bookkeeping application for daily purchases, receipts, staff payments, and monthly reports. It needs only one external service: a Postgres database (Neon in production). Sign-in, sessions, and private receipt files are handled by the app and stored in that database. Designed for Vercel’s Node.js runtime.

Business preferences confirmed for this implementation: **Malaysia, MYR, Asia/Kuala_Lumpur, cash-basis reporting**, with cash and online/bank-transfer payment methods. Statutory payroll, customer invoicing, tax setup, and inventory are deferred at the owner’s request. New organizations still require their owner to review the settings; nothing is jurisdiction-certified.

## Run locally

Requires Node.js 22.9 or newer and npm. Node 24 was used for validation.

```sh
npm ci
cp .env.example .env.local
# Fill in DATABASE_URL and DATABASE_URL_UNPOOLED (see "Neon setup").
npm run db:migrate
npm run dev
```

Open http://localhost:3000. With no database configured the app shows an honest setup screen, not fictitious financial balances. After configuring the database, create an account, confirm the email, sign in, and create your business workspace. Review the business settings before posting real records.

In local development you do not need email set up: confirmation and password-reset links are printed in the terminal running `npm run dev`. Alternatively, run `npm run user:confirm -- you@example.com` to confirm an account directly.

For a local production build:

```sh
npm run build
npm start
```

JavaScript is required for entry forms. Client-handled forms stay disabled until their handlers are attached, and never submit financial details through URL query strings.

## Neon setup

Use a **new, dedicated Neon project** for this schema. Use a separate Neon project or branch for testing; never run browser tests against production books.

1. Create a Neon project (Postgres 17, region **AWS Asia Pacific (Singapore)** for Malaysian users). Do **not** enable Neon Auth or the Neon Data API for this project: the app provides its own sign-in and its own `auth` schema.
2. In **Connect**, copy two connection strings into `.env.local`:
   - `DATABASE_URL`: the **pooled** string (host contains `-pooler`). The app uses this.
   - `DATABASE_URL_UNPOOLED`: the same string with **connection pooling switched off**. Migrations use this.
3. Run the migrations:

   ```sh
   npm run db:status    # lists pending migrations, changes nothing
   npm run db:migrate   # applies them; ends with a security self-check
   ```

   Each migration runs in its own transaction and is recorded (with a checksum) in `app_migrations.applied`, so re-running is safe and an edited, already-applied migration is refused. The final check confirms the app can switch to the restricted `authenticated` role and that every table has row-level security. If that check fails, stop and investigate before using the app.

4. Sign up and create the organization through the app. The initial chart of accounts is created atomically with the organization and its owner membership.

The migrations create all tables, indexes, constraints, database functions, row-level security policies, the `anon`/`authenticated` roles, the `auth` schema (users, sessions, email tokens, rate limits), and the receipt file table. There is deliberately no seed file: sample transactions are never inserted into a real database (disposable test data lives only in `tests/`).

Neon’s strings end in `sslmode=require`; the app and scripts upgrade that to `sslmode=verify-full`, so the database certificate is always fully verified.

## Email

Sign-up confirmation and password resets are sent by email over SMTP. Any provider works. A free option is a Gmail account with 2-Step Verification and an **app password**:

| Variable        | Gmail value                                              |
| --------------- | -------------------------------------------------------- |
| `SMTP_HOST`     | `smtp.gmail.com`                                         |
| `SMTP_PORT`     | `465`                                                    |
| `SMTP_USER`     | the full Gmail address                                   |
| `SMTP_PASSWORD` | the 16-character app password (not your normal password) |
| `MAIL_FROM`     | e.g. `SJSS Accounts <the Gmail address>`                 |

In production the app refuses sign-up and password resets with a clear message if SMTP or `APP_URL` is missing, rather than failing silently.

## Environment variables

`.env.example` contains names only. `.env.local` and all other private environment files are ignored by Git.

| Name                                  | Purpose                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                        | Required. Neon **pooled** connection string, used by the app.                                                 |
| `DATABASE_URL_UNPOOLED`               | Neon **direct** connection string, used by `npm run db:migrate` and `npm run user:confirm`.                   |
| `APP_URL`                             | Required in production. The site’s public address (e.g. `https://accounts.example.com`), used in email links. |
| `SMTP_HOST`, `SMTP_PORT`              | Outgoing mail server. Port 465 uses TLS directly; 587 uses STARTTLS.                                          |
| `SMTP_USER`, `SMTP_PASSWORD`          | Mail server login. Required in production.                                                                    |
| `MAIL_FROM`                           | Optional sender, e.g. `SJSS Accounts <you@gmail.com>`. Defaults to `SMTP_USER`.                               |
| `ALLOWED_SIGNUP_EMAILS`               | Optional invite list: comma-separated emails and/or `@domain` entries allowed to sign up. Empty = anyone.     |
| `DATABASE_POOL_MAX`                   | Optional per-instance connection limit (default 5).                                                           |
| `E2E_USE_REAL_DATABASE`               | Set to `1` only to run browser tests against the `DATABASE_URL` in `.env.local` (a disposable Neon branch).   |
| `E2E_EMAIL`, `E2E_PASSWORD`           | Test-only login for a confirmed owner with an existing disposable organization. Never set these on Vercel.    |
| `E2E_ORG_ID`                          | Optional existing test organization UUID; otherwise the test user’s default membership is used.               |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | Optional local Chrome executable when Playwright’s bundled browser is unavailable.                            |

## What is implemented

- Responsive dashboard, income/expense and cash-balance trends, expense categories, exact currency formatting, accessible chart tables, empty states, and data-quality reminders.
- Income, purchases/expenses, manual staff payments, transfers, owner contributions/drawings, supplier refunds, customer cash refunds, unpaid vendor bills, full bill settlements, and manual adjusting journals.
- Split accounts, informational tax fields, references, notes/tags, safe payment-account preferences, drafts, posting confirmation, searchable/filterable transaction lists, and 20-row pages.
- Private PDF/PNG/JPEG receipt uploads up to 3 MB, stored in the database in the same transaction as their record. File signatures are checked by both the app and the database; receipts can be added later and are downloaded only through an authenticated route.
- Email/password sign-in with email confirmation, **forgot-password reset by email**, 30-day sessions that also end after 7 days of inactivity, sign-out, and throttling of failed sign-ins, sign-ups, and emails.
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

The database recomputes totals from stored source splits or the staff-payment breakdown. It constructs journal lines itself. Client-submitted totals and journal previews are never trusted. Posting, reversals, and audit writes happen in a single database function call and transaction. Deferred balance constraints also reject incomplete journals. Operations lock the organization row, giving a simple, dependable serialization boundary for small-business posting and period closing.

Important boundaries:

- Single base currency per business; no FX rates, currency conversion, or multicurrency settlement. Currency/precision cannot change after a transaction exists.
- Cash reporting is the default; accrual views are available. Balance sheet and trial balance always use the complete accrual ledger as of the selected date. Dimension filters are intentionally restricted on whole-ledger/as-of reports.
- Bills support **full settlement**, with a required original-bill link. Partial allocation, unpaid vendor credit notes, customer invoice issuance, and accounts-receivable aging are not enabled.
- Included tax is informational. Split totals already include it. There is no automatic SST rate, tax receivable/recoverability decision, or filing.
- Staff payments are manual. No EPF/KWSP, SOCSO/PERKESO, EIS/SIP, PCB/MTD calculation, filing, or compliant payslip claim. Those features were explicitly deferred. Deductions/employer contributions can be recorded manually, but automatic statutory liability remittance allocation is not implemented; leave them at zero for the simple payment workflow.
- Capital assets are distinguished from expenses. There is no asset register, automatic depreciation, inventory costing, budgets, or automatic financial-year closing.
- The cash report is explicitly a **cash movement report**, not a standards-certified cash flow statement. Statement comparisons show movements, not an independently verified opening/closing bank balance.
- Current PDF font covers Latin text, including Malay. Unsupported script characters cause a clear export error rather than silent loss; CSV preserves Unicode. Add an appropriately licensed Noto font and regression tests before relying on PDF output in another script.
- Transactions are paginated in the rendered list; the MVP reads a consistent tenant snapshot through one SQL statement. This prevents truncation and inconsistent multi-query reports, but it is intended for small-business volumes. Move long histories to SQL aggregate reports and cursor-based queries before very large imports. Imports are capped at 1,000 rows per batch, charts at 120 months, audit UI at the latest 100 events (full history remains in Postgres).
- Receipt files count towards database storage. Neon’s Free plan includes 1 GB per project; at up to 3 MB per receipt, plan on several hundred to a few thousand receipts depending on file sizes, then move to a paid plan (storage is billed per GB-month).
- No automatic retention deletion. The optional retention setting is a review interval, not a legal requirement or a purge scheduler. Receipt files and financial history require an authorized operational retention process.
- Account/contact/staff creation is available; editing/deactivation and ownership transfer require a future audited management workflow. Owner membership cannot be demoted or removed in the app. Members are added by user ID (shown on each user’s Settings page), not by email invitation.
- Multi-factor authentication, automated malware scanning, operational alerting, and a complete downloadable database backup are deployment/operations work, not claimed as implemented UI features.

## Security model

Every tenant-owned public table has row-level security (RLS) enabled and explicit read grants. Direct writes to financial tables are revoked. Composite foreign keys enforce `(org_id, id)` ownership across references. Each public command wrapper is `SECURITY INVOKER`; its intentionally privileged implementation lives in the `private` schema, with a fixed empty search path, explicit `auth.uid()`/live membership checks, role checks for each operation, and narrowly granted execution. Anonymous callers cannot execute the command or snapshot functions.

How a request reaches the database (`lib/server/db.ts`): the app connects as the database owner, and every user request runs in one transaction that first does `set local role authenticated` and stores the signed-in user’s ID for `auth.uid()`. RLS, role checks, and audit attribution therefore apply to every query, and the settings end with the transaction, so nothing leaks between pooled connections. Only the sign-in code runs without the restricted role, and only against the `auth` tables, which the restricted role cannot read at all.

| Role       | Access                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| Owner      | All records/settings, membership grants/revocation, payroll detail, period locks, audit.                            |
| Admin      | All financial/staff data and settings, period locks and audit; cannot manage membership.                            |
| Bookkeeper | Financial records, contacts, reports, statements; staff/payment detail only with explicit staff-payment permission. |
| Staff      | Own expense drafts and their documents only; cannot post or read financial reports/journals/staff records.          |

Account-level wage totals remain visible to bookkeepers so the financial statements balance. Staff identities, register breakdowns, source descriptions, and documents are separately restricted. Payroll journal descriptions are sanitized to “Staff payment”. Authorization is based on live membership rows, not user-editable data. Removing membership takes effect on the next request, even for a user who is already signed in.

Sign-in (`lib/server/auth.ts`, `lib/server/auth-actions.ts`):

- Passwords are hashed with scrypt (N=2^17, r=8, p=1, per-password salt). Session and email tokens are 256-bit random values; only their SHA-256 hashes are stored.
- The session cookie is `HttpOnly`, `SameSite=Lax`, and in production `Secure` with the `__Host-` prefix. Sessions expire after 30 days, or 7 days without activity. Signing out deletes the session in the database.
- Email links are single-use and expire (confirmation 24 hours, reset 1 hour). Opening a link only shows a button, so email security scanners that pre-open links cannot consume it. A password reset signs out every other session.
- Sign-up and forgot-password replies are identical whether or not an account exists. Failed sign-ins are limited per email (10 per 15 minutes) and per IP (20 per 15 minutes); sign-ups per IP (10 per hour); emails per address (3 per hour).
- Email links are built from `APP_URL`, never from the request’s Host header.

Sensitive responses use `private, no-store`; do not add ISR or CDN caching to them. Next.js provides same-origin checks for Server Actions; all payloads are schema-validated again on the server. Receipt files are stored together with their attachment row in one transaction (no orphaned files), protected by the same RLS as their transaction, and append-only: neither files nor attachment records can be updated or deleted, even by privileged SQL. Downloads go through an authenticated route with attachment disposition and `nosniff`.

## Tests and quality checks

```sh
npm run check           # ESLint, TypeScript, domain/report/auth/Postgres tests
npm run build           # Production Next.js build
npx playwright install chromium
npm run test:e2e        # Isolated desktop and mobile browser tests
```

If you already have Chrome installed and the browser download is blocked:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run test:e2e
```

The browser suite starts `tests/support/db-fixture.mjs`: a disposable in-memory Postgres (PGlite) that runs the real migrations and is served over the normal Postgres protocol on `127.0.0.1:54329`. The app connects to it exactly as it connects to Neon, so the suite exercises the real schema, RLS roles, sign-up/confirmation/password reset, session cookies, posting functions, receipt storage, staff payments, report pages, and PDF/CSV downloads. Test emails are written to `.e2e-outbox.jsonl` and never sent. The fixture is never imported by the app, has no persistence, and must never be used for real records.

To also verify against Neon, create a disposable Neon branch with a confirmed test owner and business, point `.env.local` at it, then run:

```sh
E2E_USE_REAL_DATABASE=1 E2E_EMAIL=... E2E_PASSWORD=... npm run test:e2e
```

This writes test transactions and staff records and deliberately does not delete posted history. Never run it against production books.

Tests cover balance enforcement, exact minor units, invalid/zero/negative inputs, reversals, period locks, transaction atomicity, cross-tenant references, anonymous access, private receipt RLS and file-signature checks, hidden auth tables, password hashing, staff confidentiality, membership revocation, duplicate imports/references, cash/accrual dates, capitalization, historical aging, timezone boundaries, CSV escaping, PDF pagination, and the full sign-up/confirm/reset flow. Real email delivery and the Vercel deployment remain environment-dependent checks.

Next.js was upgraded to 16.4.6 on 2026-12-01 to fix advisories affecting 16.0.0–16.4.4 (the build refuses to run on affected versions). `npm audit --omit=dev` reports no production dependency vulnerabilities. The full audit reports moderate `minimatch` advisories in the ESLint development-tool dependency chain only. Do not apply `npm audit fix --force` blindly: npm’s suggested fix downgrades core lint tooling across major versions. Reassess upstream updates in CI and keep the lockfile pinned.

## Deploy to Vercel

1. Import the GitHub repository into Vercel. Select the Next.js preset and a Node 22+ runtime. The build is `npm run build`; installation is `npm ci`.
2. Run `npm run db:migrate` against the production Neon project from your computer first. Deployment never runs migrations automatically.
3. In Vercel → Settings → Environment Variables (Production), set `DATABASE_URL` (pooled), `APP_URL` (the production address), and the `SMTP_*`/`MAIL_FROM` variables. Optionally set `ALLOWED_SIGNUP_EMAILS`. Do not add `DATABASE_URL_UNPOOLED`, test passwords, or `E2E_*` variables. Redeploy after changing variables.
4. Preview deployments must not use production books: either leave `DATABASE_URL` unset for Preview (previews then show the setup screen) or point Preview at a separate Neon branch.
5. This is a server application, **not** a static export. PDF generation needs the Node runtime and the bundled `public/fonts/NotoSans-Regular.ttf` file.
6. On the live site: sign up, receive the confirmation email, sign in, sign out, and use “Forgot your password?” once.
7. Run the smoke workflow in a disposable test business: expense plus receipt, staff payment, monthly report, PDF/CSV, reversal, period lock, and cross-user access.
8. Decide on backups before accepting real records (see [docs/OPERATIONS.md](docs/OPERATIONS.md)).

## Backups, exports, and maintenance

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for backup/restore, retention, member access, and schema maintenance. Reports are useful exports, but CSV/PDF reports are not a full restorable backup. Because users, sessions, and receipt files are all in Postgres, one database backup (`pg_dump`) captures everything the app stores.

## Architecture

```text
app/                    Routes, server-rendered screens, auth pages, downloads
components/             Responsive forms, tables, charts, navigation
lib/domain/             Exact money, validation, accounting, reports, CSV import
lib/server/             Database access, sign-in/sessions, email, actions, snapshots, PDF exports
db/migrations/          Schema, roles, auth tables, posting engine, RLS, receipt files
scripts/                Migration runner and account-confirmation helper
tests/                  Unit, auth, and Postgres integration tests; browser test database
e2e/                    Desktop/mobile workflow tests
docs/                   Accounting conventions and operations
```

The database returns monetary values inside JSON as numbers; `lib/server/data.ts` normalizes them to strings at the server boundary, and the domain code converts them to `BigInt`. Dates and timestamps are returned as the exact strings Postgres produces.

Implementation references: [Neon connection pooling](https://neon.com/docs/connect/connection-pooling), [Postgres row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), and [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying). Malaysian statutory payroll was researched but deliberately not implemented after the scope clarification; future work must verify then-current official KWSP, PERKESO, and HASiL rules and employee eligibility.
