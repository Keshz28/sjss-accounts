-- The quotation document itself (usually the PDF sent to the customer), attached to the
-- quotation it belongs to: the original quote and each extra-work quote can carry their own.
-- Like receipts, the bytes live in Postgres (one atomic save, nothing extra to secure or back
-- up), capped at 3 MB. Only the people who can see quotations can see or download the files.
-- A wrong file can be removed; removing (or deleting the quotation) is recorded in the audit
-- log. Files never touch the ledger or any total.
create table public.quotation_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  quotation_id uuid not null references public.project_quotations(id) on delete cascade,
  filename text not null check (length(filename) between 1 and 160),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size integer not null check (size between 1 and 3145728),
  content bytea not null check (octet_length(content) between 1 and 3145728),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index quotation_files_quotation on public.quotation_files(org_id, quotation_id, created_at);
alter table public.quotation_files enable row level security;
revoke all on public.quotation_files from anon, authenticated;
grant select on public.quotation_files to authenticated;
create policy quotation_files_read on public.quotation_files for select to authenticated
  using (private.role_for(org_id) in ('owner', 'admin', 'bookkeeper'));

create function private.quotation_file_command(o uuid, action text, p jsonb, content bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q public.project_quotations;
  f public.quotation_files;
  file_mime text := p->>'mime';
  meta jsonb;
begin
  if auth.uid() is null or coalesce(private.role_for(o), '') not in ('owner', 'admin', 'bookkeeper') then
    raise exception 'Bookkeeper access is required to manage quotations.';
  end if;
  perform 1 from public.organizations where id = o for update;
  if action = 'add' then
    select * into q from public.project_quotations where org_id = o and id = (p->>'quotation_id')::uuid;
  elsif action = 'remove' then
    select * into f from public.quotation_files where org_id = o and id = (p->>'id')::uuid for update;
    if f.id is null then raise exception 'File not found. Reload the page.'; end if;
    select * into q from public.project_quotations where org_id = o and id = f.quotation_id;
  else
    raise exception 'Unknown quotation file action.';
  end if;
  if q.id is null then raise exception 'Quotation not found. Reload the page.'; end if;
  if not exists (select 1 from public.projects where org_id = o and id = q.project_id and status = 'active') then
    raise exception 'Reopen this project before changing its quotation files.';
  end if;
  if action = 'remove' then
    delete from public.quotation_files where org_id = o and id = f.id;
    meta := to_jsonb(f) - 'content';
    perform private.audit(o, 'quotation_file.removed', f.id, meta, null);
    return meta;
  end if;
  if content is null or octet_length(content) not between 1 and 3145728 then
    raise exception 'Choose a PDF, PNG, or JPEG up to 3 MB.';
  end if;
  -- The file signature is checked here too; the browser-supplied type is never trusted.
  if not (
    (file_mime = 'application/pdf' and substring(content from 1 for 5) = '\x255044462d'::bytea) or
    (file_mime = 'image/jpeg' and substring(content from 1 for 3) = '\xffd8ff'::bytea) or
    (file_mime = 'image/png' and substring(content from 1 for 8) = '\x89504e470d0a1a0a'::bytea)
  ) then
    raise exception 'The file contents do not match an allowed PDF, JPEG, or PNG.';
  end if;
  insert into public.quotation_files(org_id, quotation_id, filename, mime, size, content)
  values (o, q.id, coalesce(nullif(left(btrim(coalesce(p->>'filename', '')), 160), ''), 'quotation'),
          file_mime, octet_length(content), content)
  returning * into f;
  meta := (to_jsonb(f) - 'content') || jsonb_build_object('project_id', q.project_id);
  perform private.audit(o, 'quotation_file.added', f.id, null, meta);
  return meta;
end
$$;
create function public.quotation_file_command(org_id uuid, action text, payload jsonb, content bytea default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.quotation_file_command(org_id, action, payload, content)
$$;
revoke all on function private.quotation_file_command(uuid, text, jsonb, bytea),
  public.quotation_file_command(uuid, text, jsonb, bytea) from public, anon, authenticated;
grant execute on function private.quotation_file_command(uuid, text, jsonb, bytea),
  public.quotation_file_command(uuid, text, jsonb, bytea) to authenticated;

-- Same snapshot as before, plus the quotation files' details (never their contents).
create or replace function public.business_snapshot(org_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'org',(select to_jsonb(o.*) from public.organizations o where id=org_id),
  'membership',(select to_jsonb(m.*) from public.memberships m where m.org_id=business_snapshot.org_id and user_id=auth.uid()),
  'accounts',coalesce((select jsonb_agg(a order by a.code) from public.accounts a where a.org_id=business_snapshot.org_id),'[]'),
  'contacts',coalesce((select jsonb_agg(a order by a.name) from public.contacts a where a.org_id=business_snapshot.org_id),'[]'),
  'projects',coalesce((select jsonb_agg(a order by a.name) from public.projects a where a.org_id=business_snapshot.org_id),'[]'),
  'quotations',coalesce((select jsonb_agg(a order by a.date,a.created_at) from public.project_quotations a where a.org_id=business_snapshot.org_id),'[]'),
  'quotation_files',coalesce((select jsonb_agg(to_jsonb(a) - 'content' order by a.created_at) from public.quotation_files a where a.org_id=business_snapshot.org_id),'[]'),
  'staff',coalesce((select jsonb_agg(a order by a.name) from public.staff a where a.org_id=business_snapshot.org_id),'[]'),
  'transactions',coalesce((select jsonb_agg(a order by a.date desc,a.created_at desc) from public.transactions a where a.org_id=business_snapshot.org_id),'[]'),
  'splits',coalesce((select jsonb_agg(a) from public.transaction_splits a where a.org_id=business_snapshot.org_id),'[]'),
  'payroll',coalesce((select jsonb_agg(a) from public.payroll a where a.org_id=business_snapshot.org_id),'[]'),
  'entries',coalesce((select jsonb_agg(a order by a.date,a.created_at) from public.journal_entries a where a.org_id=business_snapshot.org_id),'[]'),
  'lines',coalesce((select jsonb_agg(a) from public.journal_lines a where a.org_id=business_snapshot.org_id),'[]'),
  'attachments',coalesce((select jsonb_agg(a) from public.attachments a where a.org_id=business_snapshot.org_id),'[]'),
  'bank',coalesce((select jsonb_agg(a order by a.date) from public.bank_statement_lines a where a.org_id=business_snapshot.org_id),'[]'),
  'reconciliations',coalesce((select jsonb_agg(a) from public.reconciliations a where a.org_id=business_snapshot.org_id),'[]'),
  'periods',coalesce((select jsonb_agg(a order by a.month desc) from public.periods a where a.org_id=business_snapshot.org_id),'[]'),
  'audit',coalesce((select jsonb_agg(a) from (select * from public.audit_events a where a.org_id=business_snapshot.org_id order by created_at desc limit 100) a),'[]')
 ) where private.role_for(org_id) is not null
$$;
revoke all on function public.business_snapshot(uuid) from public,anon;
grant execute on function public.business_snapshot(uuid) to authenticated;
