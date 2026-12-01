# Operations

## Before live use

- Review the organization name, MYR precision, business timezone, and cash-basis preference with the owner. Legal and tax settings can remain explicitly unconfigured while those modules are unused.
- Run `npm run db:migrate` against the intended Neon project and confirm it ends with “Security check passed”. Do not add generic write policies or grants to “fix” permission failures: financial writes are intentionally function-only.
- Use a separate Neon project or branch for development/testing and production. Never run the browser test suite against production books.
- Configure SMTP (`SMTP_*`, `MAIL_FROM`) and `APP_URL` before inviting users. Sign-up confirmation and “Forgot your password?” both depend on email. Test both on the live site.
- Optionally set `ALLOWED_SIGNUP_EMAILS` so only invited addresses can create sign-ins.
- Enter reviewed opening balances before comparing the ledger with pre-existing bank balances. A negative balance can be valid for the entered history and must not be silently repaired.
- Set up deployment/database alerts without logging receipt contents, payroll details, session cookies, or entire request bodies.

## Accounts and access management

Every person signs up with their own email and password. Each user’s ID is shown on their **Settings** page. The owner adds an already-registered user by that ID and chooses admin, bookkeeper, or staff permissions. Verify the ID belongs to the intended person. Membership changes and removal are audited. Staff visibility is a separate flag for bookkeepers; admins/owners inherently have it. A staff-role user does not gain payroll access from the flag.

Revoking membership immediately removes that organization’s data from the user’s next request. Keep the audit identity and history; sign-in records cannot be deleted while financial or audit records refer to them.

Support tasks:

- **Confirmation email never arrived:** the user can sign in again to receive a fresh link (limited to 3 emails per hour), or an operator runs `npm run user:confirm -- person@example.com` with the production `DATABASE_URL_UNPOOLED` in `.env.local`.
- **Forgotten password:** the user clicks “Forgot your password?” on the sign-in page. Resetting signs out all of their other sessions.
- **Suspected stolen session:** reset the password (ends every session), or delete the user’s rows from `auth.sessions` in the Neon SQL editor.
- **Locked out by throttling:** failed sign-ins unlock after 15 minutes. Rows in `auth.rate_limits` can be deleted to clear a limit early.

Ownership transfer is not in the app; design an audited administrative workflow if needed.

## Costs and limits (Neon)

At the time of writing, Neon’s Free plan includes 1 GB of storage and 100 compute-hours per month per project, suspends the database after 5 minutes without activity (it wakes automatically in about a second on the next request), and keeps only a **6-hour** restore history. The pay-as-you-go Launch plan has no monthly minimum, bills storage per GB-month, and keeps up to 7 days of restore history. Check [neon.com/pricing](https://neon.com/pricing) for current figures.

Receipts are the main storage cost: each is up to 3 MB and is stored in the database. Watch the storage figure in the Neon console and move to a paid plan before reaching the limit, so new entries and uploads are never refused.

## Backups and restore

CSV and PDF exports are human-readable report copies. They do not contain all source metadata, audit history, memberships, sign-ins, or receipt files and cannot restore the app by themselves.

Everything the app stores (financial records, audit history, sign-ins, sessions, and receipt files) is in one Postgres database, so one database dump is a complete backup.

1. Understand the provider’s restore window. Neon’s Free plan keeps only 6 hours of history, which protects against a recent mistake, not against an older one. A paid plan extends this.
2. Keep your own regular, encrypted copy. With PostgreSQL client tools installed, `pg_dump --format=custom --no-owner "$DATABASE_URL_UNPOOLED" > sjss-YYYY-MM-DD.dump` produces a complete backup (all schemas: `public`, `private`, `auth`, `app_migrations`). Store it encrypted, outside the computer it was made on. Never commit dumps or database passwords to Git.
3. Retain a copy of the application version, migrations, environment variable names, and operational access instructions. Keep secret values in an appropriate secret store, separately from ordinary exports.
4. Test a restore into an isolated, empty Neon project. Database roles are not part of a dump, so first run this in the new project’s SQL editor: `create role anon nologin; create role authenticated nologin; grant authenticated to current_user;`. Then run `pg_restore --no-owner --dbname "<new project's direct URL>" sjss-YYYY-MM-DD.dump`. Point a staging copy of the app at it and verify sign-in, tenant/member mappings, journal counts and account balances, receipt downloads, and report totals. Never overwrite production as a rehearsal.
5. Document recovery objectives and retention decisions with the owner/accountant. No jurisdictional record-retention period is assumed by this software.

## Private documents

Receipts accept only PDF, PNG, and JPEG up to 3 MB. The app and the database both verify the file signature against the declared type. A receipt’s file and its attachment row are written in one transaction, so a failed upload leaves nothing behind and there are no orphaned files to clean up. Files and attachment rows are append-only (no update or delete), are readable only by users who may read the source transaction, and have no public URLs. Original names are sanitized for display. No automatic malware-scanning service is included.

## Retention

`retention_months` is an optional review interval. It does not certify legal compliance and does not delete anything. Employee data is minimized. Define lawful retention, backup retention, restore testing, and document destruction with qualified local advice before enabling a retention job. The app keeps posted entries, receipt files, and audits immutable for ordinary users.

## Schema changes

Add a new file in `db/migrations/` named `YYYYMMDDHHMMSS_description.sql`; never edit a migration that has already been applied (the runner refuses changed files). Test it on a disposable Neon branch first, then run unit/database/browser tests. Review RLS and `EXECUTE` privileges after every new function/table: the migration runner’s security check fails if any `public` table lacks RLS. Keep the SQL posting rules and `lib/domain/accounting.ts` aligned; the SQL rules remain authoritative.

The application serializes commands per organization by locking its organization row. This is appropriate for a small team and prevents period-close/post races. It is not designed for high-throughput parallel posting. Measure before introducing more complex lock granularity.

The snapshot function returns a consistent view of all authorized records in one statement, but grows with tenant history. For larger businesses, migrate report aggregations into SQL and use explicit cursor pagination for lists before performance degrades. Keep user-facing exports and dashboard totals on the same accounting logic.

## Release checks

Run `npm run check`, `npm run build`, and `npm run test:e2e`. Then test on a staging Neon branch with the same migrations and Vercel configuration. Check production dependency advisories, sign-up confirmation and password-reset emails, receipt download access, reversal history, report totals, and member revocation. Do not deploy test fixtures or test credentials to production.
