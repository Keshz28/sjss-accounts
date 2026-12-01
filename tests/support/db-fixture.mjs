/** TEST ONLY: a disposable in-memory Postgres (PGlite) served over the normal Postgres wire
 * protocol on 127.0.0.1:54329. It runs the real migrations, so the app talks to it exactly as
 * it talks to Neon. Never imported by the app, never persisted, loopback only. */
import { randomBytes, scrypt } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { promisify } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const uid = 'e0000000-0000-4000-8000-000000000001',
  email = 'owner@example.test',
  password = 'test-only-password-123';
// Emails "sent" by the dev server land here (see playwright.config.ts); start clean.
rmSync('.e2e-outbox.jsonl', { force: true });

const db = new PGlite();
for (const file of readdirSync('db/migrations')
  .filter((f) => f.endsWith('.sql'))
  .sort())
  await db.exec(readFileSync(`db/migrations/${file}`, 'utf8'));

// Same format as lib/server/password.ts; signing in through the UI proves they agree.
const salt = randomBytes(16);
const key = await promisify(scrypt)(password.normalize('NFKC'), salt, 32, {
  N: 2 ** 17,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
});
await db.query(
  'insert into auth.users(id, email, password_hash, email_confirmed_at) values ($1, $2, $3, now())',
  [
    uid,
    email,
    ['scrypt', 17, 8, 1, salt.toString('base64url'), key.toString('base64url')].join('$'),
  ],
);
await db.transaction(async (tx) => {
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
  await tx.query('select public.accounting_command(null, $1, $2::jsonb)', [
    'create_org',
    JSON.stringify({
      name: 'Browser test business',
      country: 'Malaysia',
      currency: 'MYR',
      precision: 2,
      timezone: 'Asia/Kuala_Lumpur',
      basis: 'cash',
      confirmed: true,
    }),
  ]);
});

// PGlite is a single database session, so allow one client connection; the app's pool is
// limited to one connection in tests so transactions can never interleave.
const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 54329, maxConnections: 1 });
await server.start();
process.stdout.write('Test database ready on 127.0.0.1:54329\n');
const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
