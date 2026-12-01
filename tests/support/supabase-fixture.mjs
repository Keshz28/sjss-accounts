/** TEST ONLY: in-memory Supabase-shaped HTTP adapter over the real PGlite/Postgres schema.
 * It tests UI, SSR cookies, RPCs and storage workflows without hosted credentials.
 * It is never imported by the application and never binds outside loopback. */
import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
const uid = 'e0000000-0000-4000-8000-000000000001',
  email = 'owner@example.test',
  password = 'test-only-password-123';
const secret = randomBytes(32);
const files = new Map();
await db.exec(
  `create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;insert into auth.users values('${uid}');create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select,insert on storage.objects to authenticated;`,
);
for (const file of readdirSync('supabase/migrations')
  .filter((f) => f.endsWith('.sql'))
  .sort())
  await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
async function asUser(fn) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    return fn(tx);
  });
}
await asUser((tx) =>
  tx.query('select public.accounting_command(null,$1,$2::jsonb)', [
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
  ]),
);
const user = {
  id: uid,
  aud: 'authenticated',
  role: 'authenticated',
  email,
  email_confirmed_at: '2026-01-01T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: [],
};
function token() {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    payload = Buffer.from(
      JSON.stringify({
        sub: uid,
        aud: 'authenticated',
        role: 'authenticated',
        email,
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
      }),
    ).toString('base64url');
  return `${header}.${payload}.${createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')}`;
}
function authorized(req) {
  try {
    const t = req.headers.authorization?.replace('Bearer ', '') ?? '';
    const [h, p, s] = t.split('.');
    const expected = createHmac('sha256', secret).update(`${h}.${p}`).digest();
    const actual = Buffer.from(s, 'base64url');
    return (
      actual.length === expected.length &&
      timingSafeEqual(actual, expected) &&
      JSON.parse(Buffer.from(p, 'base64url')).exp > Date.now() / 1000
    );
  } catch {
    return false;
  }
}
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:54329');
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const buffer = Buffer.concat(chunks);
  const send = (status, data, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  try {
    if (url.pathname === '/health') return send(200, { ok: true });
    if (url.pathname === '/auth/v1/token') {
      const p = JSON.parse(buffer.toString());
      if (p.email !== email || p.password !== password)
        return send(400, { msg: 'Invalid test credentials' });
      return send(200, {
        access_token: token(),
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: randomBytes(30).toString('hex'),
        user,
      });
    }
    if (!authorized(req)) return send(401, { message: 'Authentication required' });
    if (url.pathname === '/auth/v1/user') return send(200, user);
    if (url.pathname === '/auth/v1/logout') return send(200, {});
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.split('/').at(-1),
        p = JSON.parse(buffer.toString());
      if (name === 'accounting_command') {
        const result = await asUser((tx) =>
          tx.query('select public.accounting_command($1,$2,$3::jsonb) value', [
            p.org_id,
            p.action,
            JSON.stringify(p.payload),
          ]),
        );
        return send(200, result.rows[0].value);
      }
      if (name === 'business_snapshot') {
        const result = await asUser((tx) =>
          tx.query('select public.business_snapshot($1) value', [p.org_id]),
        );
        return send(200, result.rows[0].value);
      }
      if (['create_staff_member', 'save_transaction_draft'].includes(name)) {
        const result = await asUser((tx) =>
          tx.query(`select public.${name}($1,$2::jsonb) value`, [
            p.org_id,
            JSON.stringify(p.payload),
          ]),
        );
        return send(200, result.rows[0].value);
      }
      if (name === 'project_command') {
        const result = await asUser((tx) =>
          tx.query('select public.project_command($1,$2,$3::jsonb) value', [
            p.org_id,
            p.action,
            JSON.stringify(p.payload),
          ]),
        );
        return send(200, result.rows[0].value);
      }
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').at(-1);
      if (!['memberships', 'organizations', 'attachments'].includes(table)) return send(404, {});
      let where = '',
        args = [];
      if (url.searchParams.has('id')) {
        where = ' where id=$1';
        args = [url.searchParams.get('id').replace(/^eq\./, '')];
      }
      if (url.searchParams.has('user_id')) {
        where = ' where user_id=$1';
        args = [url.searchParams.get('user_id').replace(/^eq\./, '')];
      }
      const result = await asUser((tx) => tx.query(`select * from public.${table}${where}`, args));
      return send(
        200,
        req.headers.accept?.includes('vnd.pgrst.object') ? (result.rows[0] ?? null) : result.rows,
      );
    }
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const path = decodeURIComponent(
        url.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?receipts\//, ''),
      );
      if (req.method === 'POST') {
        if (buffer.length > 3145728) return send(413, { message: 'Too large' });
        await asUser((tx) =>
          tx.query('insert into storage.objects(bucket_id,name) values($1,$2)', ['receipts', path]),
        );
        files.set(path, { buffer, mime: req.headers['content-type'] });
        return send(200, { Key: `receipts/${path}`, Id: crypto.randomUUID() });
      }
      const found = await asUser((tx) =>
        tx.query('select * from storage.objects where bucket_id=$1 and name=$2', [
          'receipts',
          path,
        ]),
      );
      if (!found.rows.length || !files.has(path)) return send(404, { message: 'Not found' });
      const file = files.get(path);
      return send(200, file.buffer, file.mime);
    }
    return send(404, { message: 'Unsupported test adapter operation' });
  } catch (e) {
    return send(400, { message: e.message, code: e.code ?? 'TEST_ERROR' });
  }
}).listen(54329, '127.0.0.1', () =>
  process.stdout.write('Test database adapter ready on 127.0.0.1:54329\n'),
);
