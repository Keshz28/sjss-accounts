-- Platform objects for plain Postgres (Neon). Supabase used to provide these; the
-- accounting migrations that follow depend on them unchanged:
--   * the `anon` and `authenticated` roles used by grants and row-level security,
--   * auth.uid(), which returns the signed-in user for the current transaction,
--   * auth.users, referenced by memberships, transactions and audit events.
-- The app connects as the database owner and, for every user request, runs
-- `set local role authenticated` plus `set_config('request.jwt.claim.sub', <user id>, true)`
-- inside one transaction (see lib/server/db.ts). Row-level security therefore applies
-- exactly as it did on Supabase.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end
$$;
-- Lets the owner connection switch to the restricted role per transaction.
grant authenticated to current_user;

create schema auth;
revoke all on schema auth from public;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email)) and length(email) between 3 and 320),
  password_hash text not null,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Only a SHA-256 hash of each session or email token is stored; the raw token lives only
-- in the user's cookie or email link.
create table auth.sessions (
  token_hash text primary key check (length(token_hash) = 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on auth.sessions(user_id);
create index sessions_expiry on auth.sessions(expires_at);

create table auth.email_tokens (
  token_hash text primary key check (length(token_hash) = 64),
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('confirm_email', 'reset_password')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index email_tokens_user on auth.email_tokens(user_id, purpose);
create index email_tokens_expiry on auth.email_tokens(expires_at);

-- Fixed-window counters for sign-in, sign-up and email throttling.
create table auth.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);

create function auth.uid() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- The restricted role can call auth.uid() but can never read users, password hashes,
-- sessions or tokens.
revoke all on all tables in schema auth from public, anon, authenticated;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
