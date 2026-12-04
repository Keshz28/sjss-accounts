-- A project's agreed price comes from quotations: the first quote, plus one more for every
-- piece of work added later. The total quoted, less what the customer has paid (income
-- recorded on the project), is the balance still to collect. Quotations are agreements, not
-- money movements, so they never touch the ledger or the financial reports.
create table public.project_quotations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  project_id uuid not null,
  date date not null,
  reference text not null default '' check (length(reference) <= 100),
  description text not null default '' check (length(description) <= 300),
  amount bigint not null check (amount > 0 and amount <= 999999999999),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (org_id, project_id) references public.projects(org_id, id) on delete restrict
);
create index project_quotations_project on public.project_quotations(org_id, project_id, date);
alter table public.project_quotations enable row level security;
revoke all on public.project_quotations from anon, authenticated;
grant select on public.project_quotations to authenticated;
-- Same people who can see project figures (staff are kept out of project pages).
create policy project_quotations_read on public.project_quotations for select to authenticated
  using (private.role_for(org_id) in ('owner', 'admin', 'bookkeeper'));

create function private.quotation_command(o uuid, action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  existing public.project_quotations;
  result public.project_quotations;
  target uuid;
  project uuid;
  q_amount bigint;
  q_date date;
  q_reference text := btrim(coalesce(p->>'reference', ''));
  q_description text := btrim(coalesce(p->>'description', ''));
begin
  if auth.uid() is null or coalesce(private.role_for(o), '') not in ('owner', 'admin', 'bookkeeper') then
    raise exception 'Bookkeeper access is required to manage quotations.';
  end if;
  perform 1 from public.organizations where id = o for update;
  if action in ('update', 'delete') then
    target := (p->>'id')::uuid;
    select * into existing from public.project_quotations where org_id = o and id = target for update;
    if existing.id is null then raise exception 'Quotation not found. Reload the page.'; end if;
    project := existing.project_id;
  elsif action = 'add' then
    target := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
    project := (p->>'project_id')::uuid;
    if exists (select 1 from public.project_quotations where org_id = o and id = target) then
      raise exception 'This quotation was already saved. Reload the page.';
    end if;
  else
    raise exception 'Unknown quotation action.';
  end if;
  if not exists (select 1 from public.projects where org_id = o and id = project and status = 'active') then
    raise exception 'Choose an active project. Reopen an archived project before changing its quotations.';
  end if;
  if action = 'delete' then
    delete from public.project_quotations where org_id = o and id = target;
    perform private.audit(o, 'quotation.deleted', target, to_jsonb(existing), null);
    return to_jsonb(existing);
  end if;
  q_amount := (p->>'amount')::bigint;
  q_date := (p->>'date')::date;
  if q_amount is null or q_amount <= 0 or q_amount > 999999999999 then
    raise exception 'Enter a quoted amount greater than zero.';
  end if;
  if q_date is null then raise exception 'Enter the quotation date.'; end if;
  if length(q_reference) > 100 or length(q_description) > 300 then
    raise exception 'Keep the quote number to 100 characters and the description to 300.';
  end if;
  if action = 'add' then
    if q_description = '' then
      q_description := case when exists (select 1 from public.project_quotations where org_id = o and project_id = project)
                            then 'Additional work' else 'Original quotation' end;
    end if;
    insert into public.project_quotations(id, org_id, project_id, date, reference, description, amount)
    values (target, o, project, q_date, q_reference, q_description, q_amount) returning * into result;
    perform private.audit(o, 'quotation.added', result.id, null, to_jsonb(result));
  else
    update public.project_quotations
       set date = q_date, reference = q_reference, description = q_description, amount = q_amount
     where org_id = o and id = target returning * into result;
    perform private.audit(o, 'quotation.updated', result.id, to_jsonb(existing), to_jsonb(result));
  end if;
  return to_jsonb(result);
end
$$;
create function public.quotation_command(org_id uuid, action text, payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select private.quotation_command(org_id, action, payload) $$;
revoke all on function private.quotation_command(uuid, text, jsonb), public.quotation_command(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function private.quotation_command(uuid, text, jsonb), public.quotation_command(uuid, text, jsonb) to authenticated;

-- Same snapshot as before, plus the quotations (empty for staff, by the policy above).
create or replace function public.business_snapshot(org_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'org',(select to_jsonb(o.*) from public.organizations o where id=org_id),
  'membership',(select to_jsonb(m.*) from public.memberships m where m.org_id=business_snapshot.org_id and user_id=auth.uid()),
  'accounts',coalesce((select jsonb_agg(a order by a.code) from public.accounts a where a.org_id=business_snapshot.org_id),'[]'),
  'contacts',coalesce((select jsonb_agg(a order by a.name) from public.contacts a where a.org_id=business_snapshot.org_id),'[]'),
  'projects',coalesce((select jsonb_agg(a order by a.name) from public.projects a where a.org_id=business_snapshot.org_id),'[]'),
  'quotations',coalesce((select jsonb_agg(a order by a.date,a.created_at) from public.project_quotations a where a.org_id=business_snapshot.org_id),'[]'),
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
