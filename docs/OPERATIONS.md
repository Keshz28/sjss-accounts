# Operations

## Before live use

- Review the organization name, MYR precision, business timezone, and cash-basis preference with the owner. Legal and tax settings can remain explicitly unconfigured while those modules are unused.
- Apply the migration to the intended project, run its advisors, and verify every application table has RLS. Keep the `private` schema unexposed. Do not add generic write policies to “fix” permission failures: financial writes are intentionally RPC-only.
- Use separate projects for development/staging and production. Never run the browser test suite against production books.
- Configure reliable email delivery and account recovery through Supabase operations. The app provides sign-in/sign-up/sign-out; a password-reset UI is not included.
- Enter reviewed opening balances before comparing the ledger with pre-existing bank balances. A negative balance can be valid for the entered history and must not be silently repaired.
- Set up deployment/database alerts without logging receipt contents, payroll details, auth tokens, or entire request bodies.

## Access management

The owner can add an already registered user by their Auth user UUID and choose admin, bookkeeper, or staff permissions. Verify the UUID belongs to the intended person. Membership changes and removal are audited. Staff visibility is a separate flag for bookkeepers; admins/owners inherently have it. A staff-role user does not gain payroll access from the flag.

Revoking membership immediately removes database/storage access for that organization. Keep the audit identity and history. Deleting an Auth user is not a substitute for access revocation and is restricted by financial/audit foreign keys. Ownership transfer is not in the app; design an audited administrative workflow if needed.

## Backups and restore

CSV and PDF exports are human-readable report copies. They do not contain all source metadata, all audit history, all memberships, or binary receipts and cannot restore the app by themselves.

1. Enable a suitable Supabase database backup/PITR arrangement for the business’s recovery requirements. Verify actual plan coverage and recent successful backups in the project dashboard rather than assuming a schedule.
2. Maintain an independently protected database export using supported Supabase/`pg_dump` tooling and encryption. Obtain CLI syntax with `npx supabase db dump --help`; do not put database passwords in source control or shell history. Preserve public/private schema objects, their grants, functions and data. Account for Auth identities when planning a restore.
3. Back up **Storage object bytes separately** through the supported Storage API or S3 interface into a private encrypted destination. Preserve original object paths and an object manifest. A SQL dump of `storage.objects` is metadata, not a backup of the documents themselves.
4. Retain a copy of the application version, migrations, configuration names, email templates, and operational access instructions. Keep secret values in an appropriate secret store, separately from ordinary exports.
5. Test a restore into an isolated project. Apply schema/grants/RLS, restore data and documents consistently, verify tenant/member mappings, compare journal counts and account balances, and test private downloads and report totals. Reconnect a staging app to it; never overwrite production as a rehearsal.
6. Document recovery objectives and retention decisions with the owner/accountant. No jurisdictional record-retention period is assumed by this software.

Official reference: [Supabase database backups](https://supabase.com/docs/guides/platform/backups). Review the current provider documentation and service settings when implementing the operational backup process.

## Private documents and failed uploads

The upload endpoint accepts only PDF, PNG, and JPEG up to 3 MB, verifies MIME against file signatures, and writes a random safe path under `<organization>/<transaction>/<UUID>.<extension>`. Original names are sanitized for display. Retrieval verifies the authenticated user and current RLS permissions; there are no public URLs.

Storage upload and attachment-row insertion span two systems. A network or linking failure can leave a private object without an attachment row. The UI reports this and leaves the transaction as a draft. Retries create new safe objects, not overwrites.

For cleanup, an authorized operator should list candidate objects without an `attachments.path` match, review age and upload errors, verify that no transaction/document link exists, record an approval/audit note, and remove only confirmed orphans through the Storage API. Do not delete directly from Storage metadata tables. Never purge attached originals to correct posted records. No automatic purge or malware-scanning service is included.

## Retention

`retention_months` is an optional review interval. It does not certify legal compliance and does not delete anything. Employee data is minimized. Define lawful retention, backup retention, restore testing, and document destruction with qualified local advice before enabling a retention job. The app keeps posted entries and audits immutable for ordinary users.

## Schema changes

Use additive, reviewed migrations and a disposable database first. Create migration files through `npx supabase migration new NAME`. Run unit/database/browser tests and the database advisors. Review RLS and `EXECUTE` privileges after every new function/table. Keep the SQL posting rules and `lib/domain/accounting.ts` aligned; the SQL rules remain authoritative for bypass attempts.

The application currently serializes commands per organization by locking its organization row. This is appropriate for a small team and prevents period-close/post races. It is not designed for high-throughput parallel posting. Measure before introducing more complex lock granularity.

The snapshot RPC returns a consistent view of all authorized records in one statement. It intentionally avoids the default API row-limit truncation, but grows with tenant history. For larger businesses, migrate report aggregations into SQL and use explicit cursor pagination for lists before performance degrades. Keep user-facing exports and dashboard totals on the same accounting logic.

## Release checks

Run `npm run check`, `npm run build`, and `npm run test:e2e`. Then run real-provider smoke tests on staging with the same migration and Vercel configuration. Check production dependency advisories, private bucket settings, auth confirmation, receipt download access, reversal history, report totals, and member revocation. Do not deploy a test adapter or test credentials to production.
