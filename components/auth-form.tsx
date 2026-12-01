'use client';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import {
  authAction,
  confirmEmail,
  requestPasswordReset,
  resetPassword,
} from '@/lib/server/auth-actions';
const initial = { ok: false, message: '' };
function Status({ state }: { state: { ok: boolean; message: string } }) {
  return state.message ? (
    <p role="status" className={state.ok ? 'notice' : 'error'}>
      {state.message}
    </p>
  ) : null;
}
export function AuthForm() {
  const [signup, setSignup] = useState(false);
  const [state, action, pending] = useActionState(authAction, initial);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="mode" value={signup ? 'signup' : 'signin'} />
      <label>
        Email address
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@business.com"
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={12}
          maxLength={128}
          required
          placeholder="At least 12 characters"
        />
      </label>
      <Status state={state} />
      <button disabled={pending} type="submit">
        {pending ? 'Please wait…' : signup ? 'Create account' : 'Sign in securely'} <span>→</span>
      </button>
      <button className="text-button" type="button" onClick={() => setSignup(!signup)}>
        {signup ? 'Already have an account? Sign in' : 'New here? Create an account'}
      </button>
      {!signup && (
        <Link className="small" href="/forgot-password">
          Forgot your password?
        </Link>
      )}
    </form>
  );
}
export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  return (
    <form action={action} className="stack">
      <label>
        Email address
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@business.com"
        />
      </label>
      <Status state={state} />
      <button disabled={pending} type="submit">
        {pending ? 'Please wait…' : 'Email me a reset link'} <span>→</span>
      </button>
      <Link className="small" href="/login">
        Back to sign in
      </Link>
    </form>
  );
}
export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, initial);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="token" value={token} />
      <label>
        New password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
          placeholder="At least 12 characters"
        />
      </label>
      <label>
        Repeat new password
        <input
          name="confirm_password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
      </label>
      <Status state={state} />
      <button disabled={pending} type="submit">
        {pending ? 'Please wait…' : 'Save new password'} <span>→</span>
      </button>
      <Link className="small" href="/forgot-password">
        Need a new link?
      </Link>
    </form>
  );
}
export function ConfirmEmailForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(confirmEmail, initial);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="token" value={token} />
      <Status state={state} />
      <button disabled={pending} type="submit">
        {pending ? 'Please wait…' : 'Confirm my email'} <span>→</span>
      </button>
      <Link className="small" href="/login">
        Back to sign in
      </Link>
    </form>
  );
}
