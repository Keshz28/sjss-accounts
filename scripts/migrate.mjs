// Applies db/migrations/*.sql in filename order. Usage:
//   npm run db:status    list applied/pending migrations, change nothing
//   npm run db:migrate   apply pending migrations
// Uses DATABASE_URL_UNPOOLED (Neon's direct connection) and falls back to DATABASE_URL.
import pg from 'pg';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const dryRun = process.argv.includes('--dry-run');
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL_UNPOOLED (or DATABASE_URL) in .env.local first. See README.md.');
  process.exit(1);
}
if (!process.env.DATABASE_URL_UNPOOLED && /-pooler\./.test(url))
  console.warn('Note: using a pooled connection. Prefer DATABASE_URL_UNPOOLED for migrations.\n');

const dir = new URL('../db/migrations/', import.meta.url);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const client = new pg.Client({
  // Same as lib/server/db.ts: pin strict certificate checks for Neon's sslmode=require.
  connectionString: url.replace(/([?&]sslmode=)(require|prefer|verify-ca)(?=&|$)/, '$1verify-full'),
  connectionTimeoutMillis: 30_000,
});

try {
  await client.connect();
  const { rows: info } = await client.query(
    'select current_database() as db, current_user as role, version() as version',
  );
  console.log(`Database: ${info[0].db} as ${info[0].role}\n${info[0].version.split(',')[0]}\n`);
  // Only one migration run at a time, even from two terminals or deploys.
  await client.query('select pg_advisory_lock(7302918441)');
  const { rows: exists } = await client.query(
    "select to_regclass('app_migrations.applied') is not null as ok",
  );
  if (!exists[0].ok && !dryRun)
    await client.query(`create schema app_migrations;
      revoke all on schema app_migrations from public;
      create table app_migrations.applied(
        name text primary key, checksum text not null, applied_at timestamptz not null default now());`);
  const applied = new Map(
    exists[0].ok || !dryRun
      ? (await client.query('select name, checksum from app_migrations.applied')).rows.map((r) => [
          r.name,
          r.checksum,
        ])
      : [],
  );
  let pending = 0;
  for (const file of files) {
    const sql = readFileSync(new URL(file, dir), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(file)) {
      if (applied.get(file) !== checksum)
        throw new Error(
          `${file} was edited after it was applied. Never edit an applied migration; add a new one instead.`,
        );
      console.log(`  ✓ ${file}`);
      continue;
    }
    pending++;
    if (dryRun) {
      console.log(`  • ${file}  (pending)`);
      continue;
    }
    process.stdout.write(`  → ${file} … `);
    // Each migration is all-or-nothing: on any error nothing from that file is kept.
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into app_migrations.applied(name, checksum) values ($1, $2)', [
        file,
        checksum,
      ]);
      await client.query('commit');
      console.log('applied');
    } catch (error) {
      await client.query('rollback');
      console.log('FAILED');
      throw error;
    }
  }
  if (dryRun) {
    console.log(`\n${pending} pending migration(s). Run "npm run db:migrate" to apply them.`);
  } else {
    console.log(pending ? `\nApplied ${pending} migration(s).` : '\nAlready up to date.');
    // Self-check: the app must be able to switch to the restricted role, and every table
    // in the public schema must have row-level security switched on.
    await client.query('begin');
    await client.query('set local role authenticated');
    await client.query('select auth.uid(), count(*) from public.organizations');
    await client.query('rollback');
    const { rows: open } = await client.query(`select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    if (open.length)
      throw new Error(`Row-level security is OFF for: ${open.map((r) => r.relname).join(', ')}`);
    console.log(
      'Security check passed: restricted role works and every table has row-level security.',
    );
  }
} catch (error) {
  console.error(`\nMigration stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
