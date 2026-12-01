import 'server-only';
import { Pool, types as pgTypes, type PoolClient, type QueryResultRow } from 'pg';

/** True when a Postgres connection string is configured (Neon in production). */
export function configured() {
  return Boolean(process.env.DATABASE_URL);
}

// Return date and timestamp columns as the exact strings Postgres produces, the same shape
// the previous HTTP API returned. JSON, numeric and bigint values are left to pg's defaults:
// json/jsonb are parsed, bigint/numeric stay strings, so money is never turned into a float.
const DATE = 1082,
  TIMESTAMP = 1114,
  TIMESTAMPTZ = 1184;
const types = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === DATE || oid === TIMESTAMP || oid === TIMESTAMPTZ
      ? (value: string) => value
      : pgTypes.getTypeParser(oid, format)) as typeof pgTypes.getTypeParser,
};

/**
 * Neon's strings use sslmode=require. pg currently treats that as full certificate
 * verification but will weaken it in v9, so pin the strict mode explicitly.
 */
export function strictTls(url: string) {
  return url.replace(/([?&]sslmode=)(require|prefer|verify-ca)(?=&|$)/, '$1verify-full');
}

const holder = globalThis as unknown as { sjssPool?: Pool };
function pool(): Pool {
  if (!configured())
    throw new Error('The database is not configured. Follow the README setup steps.');
  if (!holder.sjssPool) {
    const created = new Pool({
      connectionString: strictTls(process.env.DATABASE_URL!),
      max: Number(process.env.DATABASE_POOL_MAX) || 5,
      // Neon closes idle connections and can scale to zero; keep idle clients short-lived.
      idleTimeoutMillis: 10_000,
      // A suspended Neon compute can take a few seconds to wake.
      connectionTimeoutMillis: 15_000,
      types,
    });
    // Without a listener, an idle connection dropped by the server would crash the process.
    created.on('error', (error) => console.error('Database connection closed:', error.message));
    holder.sjssPool = created;
  }
  return holder.sjssPool;
}

export type Sql = <T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
) => Promise<T[]>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `setup` is extra SQL sent in the same round trip as BEGIN. Every round trip to the
 * database costs network latency, so the opening statements are sent together.
 */
async function transaction<T>(setup: string, work: (sql: Sql) => Promise<T>): Promise<T> {
  const client: PoolClient = await pool().connect();
  let broken = false;
  try {
    await client.query(`begin; set local statement_timeout = '20s';${setup}`);
    const result = await work(async (text, params) => (await client.query(text, params)).rows);
    // Deferred constraints (balanced journals) are checked here; a failure rolls back.
    await client.query('commit');
    return result;
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

/**
 * Runs `work` in one transaction as the signed-in user. Row-level security, role checks
 * and auth.uid() in the database all see this user, exactly as with the previous provider.
 */
export function asUser<T>(userId: string, work: (sql: Sql) => Promise<T>): Promise<T> {
  // Inlined into SQL only after a strict UUID check, so it cannot inject anything.
  if (!UUID.test(userId)) throw new Error('Invalid user.');
  return transaction(
    ` set local role authenticated; select set_config('request.jwt.claim.sub', '${userId}', true);`,
    work,
  );
}

/**
 * Runs `work` with the owner connection's privileges. Only the sign-in/session code uses
 * this, for the auth.* tables; business data must always go through asUser.
 */
export function asSystem<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
  return transaction('', work);
}
