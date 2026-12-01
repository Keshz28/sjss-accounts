'use server';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { asSystem } from './db';
import { hashPassword, hashToken, newToken, verifyPassword } from './password';
import { clientIp, count, endSession, limited, startSession, throttle } from './auth';
import { appUrl, assertMailReady, sendLinkEmail } from './mail';

export type AuthResult = { ok: boolean; message: string };

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .pipe(z.email('Enter a valid email address.'));
const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Use 128 characters or fewer.');
const tokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'This link is invalid. Request a new one.');

function failure(error: unknown): AuthResult {
  if (error instanceof z.ZodError)
    return { ok: false, message: error.issues.map((i) => i.message).join(' ') };
  console.error('Authentication error:', error);
  return {
    ok: false,
    message:
      error instanceof Error && /not configured/.test(error.message)
        ? error.message
        : 'Something went wrong. Please try again in a moment.',
  };
}

// Compared against when an email has no account, so both cases take the same time.
let dummy: Promise<string> | undefined;
const dummyHash = () => (dummy ??= hashPassword(newToken()));

/** Optional invite list: ALLOWED_SIGNUP_EMAILS="owner@x.com, @mybusiness.com". */
function signupAllowed(email: string) {
  const list = (process.env.ALLOWED_SIGNUP_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return (
    !list.length ||
    list.some((entry) => (entry.startsWith('@') ? email.endsWith(entry) : email === entry))
  );
}

/** Emails a single-use link. At most 3 emails per address per hour; extra requests are skipped. */
async function emailLink(
  userId: string,
  email: string,
  purpose: 'confirm_email' | 'reset_password',
) {
  if (await throttle(`email:${email}`, 3, 3600)) return;
  const token = newToken(),
    confirm = purpose === 'confirm_email';
  await asSystem(async (sql) => {
    // Only the newest link of each kind works; expired links are tidied up at the same time.
    await sql(
      'delete from auth.email_tokens where (user_id = $1 and purpose = $2) or expires_at <= now()',
      [userId, purpose],
    );
    await sql(
      `insert into auth.email_tokens(token_hash, user_id, purpose, expires_at)
       values ($1, $2, $3, now() + make_interval(hours => $4))`,
      [hashToken(token), userId, purpose, confirm ? 24 : 1],
    );
  });
  await sendLinkEmail(
    confirm
      ? {
          to: email,
          subject: 'Confirm your SJSS Accounts email',
          intro: 'Confirm your email address to finish creating your SJSS Accounts sign-in.',
          action: 'Confirm my email',
          link: `${appUrl()}/auth/confirm?token=${token}`,
          outro: 'This link expires in 24 hours. If you did not sign up, ignore this email.',
        }
      : {
          to: email,
          subject: 'Reset your SJSS Accounts password',
          intro: 'We received a request to reset your SJSS Accounts password.',
          action: 'Choose a new password',
          link: `${appUrl()}/reset-password?token=${token}`,
          outro:
            'This link expires in 1 hour. If you did not ask for this, ignore this email; your password is unchanged.',
        },
  );
}

export async function authAction(_state: AuthResult, form: FormData): Promise<AuthResult> {
  try {
    const email = emailSchema.parse(form.get('email'));
    const password = passwordSchema.parse(form.get('password'));
    const ip = await clientIp();
    if (form.get('mode') === 'signup') {
      if (!signupAllowed(email))
        return {
          ok: false,
          message: 'Sign-up is limited to invited email addresses. Ask the business owner.',
        };
      assertMailReady();
      if (await throttle(`signup-ip:${ip}`, 10, 3600))
        return { ok: false, message: 'Too many sign-ups from this network. Try again later.' };
      const hash = await hashPassword(password);
      const [user] = await asSystem((sql) =>
        sql<{ id: string; email_confirmed_at: string | null }>(
          `with created as (
             insert into auth.users(email, password_hash) values ($1, $2)
             on conflict (email) do nothing returning id, email_confirmed_at)
           select id, email_confirmed_at from created
           union all
           select id, email_confirmed_at from auth.users
            where email = $1 and not exists (select 1 from created)`,
          [email, hash],
        ),
      );
      // An existing confirmed account gets no email and the same reply, so sign-up cannot
      // be used to discover who has an account.
      if (!user.email_confirmed_at) await emailLink(user.id, email, 'confirm_email');
      return {
        ok: true,
        message:
          'Check your email for a confirmation link (it expires in 24 hours), then sign in here.',
      };
    }
    if (
      (await limited(`signin-ip:${ip}`, 20, 900)) ||
      (await limited(`signin-email:${email}`, 10, 900))
    )
      return {
        ok: false,
        message: 'Too many failed sign-in attempts. Wait 15 minutes, or reset your password.',
      };
    const [user] = await asSystem((sql) =>
      sql<{ id: string; password_hash: string; email_confirmed_at: string | null }>(
        'select id, password_hash, email_confirmed_at from auth.users where email = $1',
        [email],
      ),
    );
    const valid = await verifyPassword(password, user?.password_hash ?? (await dummyHash()));
    if (!user || !valid) {
      await count(`signin-ip:${ip}`, 900);
      await count(`signin-email:${email}`, 900);
      return { ok: false, message: 'Incorrect email or password.' };
    }
    if (!user.email_confirmed_at) {
      assertMailReady();
      await emailLink(user.id, email, 'confirm_email');
      return {
        ok: false,
        message: 'Confirm your email address first. We have sent you a new confirmation link.',
      };
    }
    await asSystem((sql) => startSession(sql, user.id));
  } catch (e) {
    return failure(e);
  }
  redirect('/');
}

export async function confirmEmail(_state: AuthResult, form: FormData): Promise<AuthResult> {
  try {
    const token = tokenSchema.parse(form.get('token'));
    if (await throttle(`token-ip:${await clientIp()}`, 30, 900))
      return { ok: false, message: 'Too many attempts. Wait 15 minutes and try again.' };
    const confirmed = await asSystem(async (sql) => {
      const [row] = await sql<{ user_id: string }>(
        `delete from auth.email_tokens
          where token_hash = $1 and purpose = 'confirm_email' and expires_at > now()
          returning user_id`,
        [hashToken(token)],
      );
      if (!row) return false;
      await sql(
        'update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = $1',
        [row.user_id],
      );
      await startSession(sql, row.user_id);
      return true;
    });
    if (!confirmed)
      return {
        ok: false,
        message: 'This link is invalid or has expired. Sign in to receive a new confirmation link.',
      };
  } catch (e) {
    return failure(e);
  }
  redirect('/');
}

export async function requestPasswordReset(
  _state: AuthResult,
  form: FormData,
): Promise<AuthResult> {
  try {
    const email = emailSchema.parse(form.get('email'));
    assertMailReady();
    if (await throttle(`reset-ip:${await clientIp()}`, 10, 3600))
      return { ok: false, message: 'Too many requests from this network. Try again later.' };
    const [user] = await asSystem((sql) =>
      sql<{ id: string }>('select id from auth.users where email = $1', [email]),
    );
    if (user)
      await emailLink(user.id, email, 'reset_password').catch((e) =>
        console.error('Password reset email failed:', e),
      );
    // The same reply either way, so this form cannot reveal who has an account.
    return {
      ok: true,
      message:
        'If that email has an account, a reset link is on its way. It expires in 1 hour. Check your spam folder too.',
    };
  } catch (e) {
    return failure(e);
  }
}

export async function resetPassword(_state: AuthResult, form: FormData): Promise<AuthResult> {
  try {
    const token = tokenSchema.parse(form.get('token'));
    const password = passwordSchema.parse(form.get('password'));
    if (password !== form.get('confirm_password'))
      return { ok: false, message: 'The two passwords do not match.' };
    if (await throttle(`token-ip:${await clientIp()}`, 30, 900))
      return { ok: false, message: 'Too many attempts. Wait 15 minutes and try again.' };
    const hash = await hashPassword(password);
    const changed = await asSystem(async (sql) => {
      const [row] = await sql<{ user_id: string }>(
        `delete from auth.email_tokens
          where token_hash = $1 and purpose = 'reset_password' and expires_at > now()
          returning user_id`,
        [hashToken(token)],
      );
      if (!row) return false;
      await sql(
        `update auth.users set password_hash = $2, updated_at = now(),
           email_confirmed_at = coalesce(email_confirmed_at, now())
         where id = $1`,
        [row.user_id, hash],
      );
      // A reset signs out every existing session, e.g. on a lost or shared device.
      await sql('delete from auth.sessions where user_id = $1', [row.user_id]);
      await startSession(sql, row.user_id);
      return true;
    });
    if (!changed)
      return {
        ok: false,
        message: 'This reset link is invalid or has expired. Request a new one.',
      };
  } catch (e) {
    return failure(e);
  }
  redirect('/');
}

export async function signOut() {
  await endSession();
  (await cookies()).delete('sjss-org');
  redirect('/login');
}
