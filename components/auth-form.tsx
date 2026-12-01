'use client';
import { useActionState, useState } from 'react';
import { authAction } from '@/lib/server/actions';
export function AuthForm() {
  const [signup, setSignup] = useState(false);
  const [state, action, pending] = useActionState(authAction, { ok: false, message: '' });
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
          required
          placeholder="At least 12 characters"
        />
      </label>
      {state.message && (
        <p role="status" className={state.ok ? 'notice' : 'error'}>
          {state.message}
        </p>
      )}
      <button disabled={pending} type="submit">
        {pending ? 'Please wait…' : signup ? 'Create account' : 'Sign in securely'} <span>→</span>
      </button>
      <button className="text-button" type="button" onClick={() => setSignup(!signup)}>
        {signup ? 'Already have an account? Sign in' : 'New here? Create an account'}
      </button>
    </form>
  );
}
