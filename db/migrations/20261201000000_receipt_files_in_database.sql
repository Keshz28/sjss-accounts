-- Receipt files live in Postgres next to their attachment row, so an upload is one atomic
-- transaction: there are no orphaned files and no separate storage service to secure,
-- pay for, or back up. Files are capped at 3 MB and protected by the same row-level
-- security as the transaction they belong to.
create table public.attachment_files (
  attachment_id uuid primary key,
  org_id uuid not null,
  content bytea not null check (octet_length(content) between 1 and 3145728),
  foreign key (org_id, attachment_id) references public.attachments(org_id, id) on delete restrict
);
alter table public.attachment_files enable row level security;
revoke all on public.attachment_files from anon, authenticated;
grant select on public.attachment_files to authenticated;
create policy attachment_file_read on public.attachment_files for select to authenticated using (
  exists (
    select 1 from public.attachments a
    where a.org_id = attachment_files.org_id and a.id = attachment_files.attachment_id
      and private.can_read_transaction(a.org_id, a.transaction_id)
  )
);

-- Originals stay available for audit: no overwrite or delete, even for privileged SQL.
create function private.immutable_file() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Receipt files are append-only. Attach a new file instead.';
end
$$;
create trigger immutable_attachment_files before update or delete on public.attachment_files
  for each row execute function private.immutable_file();
create trigger immutable_attachments before update or delete on public.attachments
  for each row execute function private.immutable_file();

create function private.add_attachment(o uuid, p jsonb, content bytea) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t uuid := (p->>'transaction_id')::uuid;
  file_mime text := p->>'mime';
  n uuid := gen_random_uuid();
  out_json jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
  if private.role_for(o) is null then raise exception 'You do not have access to this business.'; end if;
  if t is null or not private.can_read_transaction(o, t) then raise exception 'Transaction access required.'; end if;
  if content is null or octet_length(content) not between 1 and 3145728 then
    raise exception 'Choose a PDF, PNG, or JPEG up to 3 MB.';
  end if;
  -- The server re-checks the file signature; the browser-supplied type is never trusted.
  if not (
    (file_mime = 'application/pdf' and substring(content from 1 for 5) = '\x255044462d'::bytea) or
    (file_mime = 'image/jpeg' and substring(content from 1 for 3) = '\xffd8ff'::bytea) or
    (file_mime = 'image/png' and substring(content from 1 for 8) = '\x89504e470d0a1a0a'::bytea)
  ) then
    raise exception 'The file contents do not match an allowed PDF, JPEG, or PNG.';
  end if;
  insert into public.attachments(id, org_id, transaction_id, path, filename, mime, size)
  values (
    n, o, t,
    o::text || '/' || t::text || '/' || n::text || case file_mime
      when 'application/pdf' then '.pdf' when 'image/png' then '.png' else '.jpg' end,
    coalesce(nullif(btrim(p->>'filename'), ''), 'receipt'),
    file_mime,
    octet_length(content)
  )
  returning to_jsonb(attachments.*) into out_json;
  insert into public.attachment_files(attachment_id, org_id, content) values (n, o, content);
  perform private.audit(o, 'attachment.added', n, null, out_json);
  return out_json;
end
$$;
create function public.add_attachment(org_id uuid, payload jsonb, content bytea) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.add_attachment(org_id, payload, content)
$$;

revoke all on function private.immutable_file() from public, anon, authenticated;
revoke all on function private.add_attachment(uuid, jsonb, bytea), public.add_attachment(uuid, jsonb, bytea)
  from public, anon, authenticated;
grant execute on function private.add_attachment(uuid, jsonb, bytea), public.add_attachment(uuid, jsonb, bytea)
  to authenticated;
