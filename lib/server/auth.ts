import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { asSystem, configured, type Sql } from './db';
import { hashToken, newToken } from './password';

export type User = { id: string; email: string };

/** Sessions end 30 days after sign-in, or after 7 days without any activity. */
const SESSION_DAYS = 30,
  IDLE_DAYS = 7;
// The __Host- prefix makes browsers refuse the cookie unless it is Secure, host-only and
// path=/. Plain http://localhost development cannot use it.
export const SESSION_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Host-sjss-session' : 'sjss-session';

/** The signed-in, email-confirmed user for this request, or null. Cached per request. */
export const currentUser = cache(async (): Promise<User | null> => {
  if (!configured()) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  return asSystem(async (sql) => {
    const [row] = await sql<User & { stale: boolean }>(
      `select u.id, u.email, s.last_seen_at < now() - interval '1 hour' as stale
         from auth.sessions s join auth.users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now()
          and s.last_seen_at > now() - make_interval(days => $2)
          and u.email_confirmed_at is not null`,
      [hashToken(token), IDLE_DAYS],
    );
    if (!row) return null;
    // Record activity at most hourly to keep the idle timeout without a write per page view.
    if (row.stale)
      await sql('update auth.sessions set last_seen_at = now() where token_hash = $1', [
        hashToken(token),
      ]);
    return { id: row.id, email: row.email };
  });
});

/** Creates a session and sets its cookie. Only callable from a Server Action. */
export async function startSession(sql: Sql, userId: string) {
  const token = newToken();
  await sql('delete from auth.sessions where user_id = $1 and expires_at <= now()', [userId]);
  await sql(
    `insert into auth.sessions(token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), userId, SESSION_DAYS],
  );
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && configured())
    await asSystem((sql) =>
      sql('delete from auth.sessions where token_hash = $1', [hashToken(token)]),
    );
  jar.delete(SESSION_COOKIE);
}

/** Best-effort client IP. Vercel sets x-real-ip/x-forwarded-for itself. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
}

/** Fixed-window throttle. `count` adds a hit; checking alone never does. */
export async function limited(key: string, limit: number, windowSeconds: number) {
  return asSystem(async (sql) => {
    const [row] = await sql<{ hits: number }>(
      `select hits from auth.rate_limits
        where key = $1 and window_start > now() - make_interval(secs => $2)`,
      [key, windowSeconds],
    );
    return (row?.hits ?? 0) >= limit;
  });
}
export async function count(key: string, windowSeconds: number) {
  await asSystem((sql) =>
    sql(
      `insert into auth.rate_limits as r(key, window_start, hits) values ($1, now(), 1)
       on conflict (key) do update set
         hits = case when r.window_start <= now() - make_interval(secs => $2) then 1 else r.hits + 1 end,
         window_start = case when r.window_start <= now() - make_interval(secs => $2) then now() else r.window_start end`,
      [key, windowSeconds],
    ),
  );
}
/** Checks and counts in one step; returns true when the caller is over the limit. */
export async function throttle(key: string, limit: number, windowSeconds: number) {
  if (await limited(key, limit, windowSeconds)) return true;
  await count(key, windowSeconds);
  return false;
}
