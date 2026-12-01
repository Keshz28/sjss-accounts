-- Projects are dimensions within a business; bank accounts and the chart of accounts stay shared.
-- Existing transactions and journals intentionally remain General (project_id IS NULL).
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  name text not null check(length(trim(name)) between 1 and 160),
  description text not null default '' check(length(description) <= 1000),
  status text not null default 'active' check(status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  unique(org_id, id)
);
create unique index projects_org_name on public.projects(org_id, lower(trim(name)));
alter table public.projects enable row level security;
revoke all on public.projects from anon, authenticated;
grant select on public.projects to authenticated;
create policy projects_read on public.projects for select to authenticated using(private.role_for(org_id) is not null);

alter table public.transactions add column project_id uuid,
  add constraint transactions_project_fk foreign key(org_id,project_id) references public.projects(org_id,id) on delete restrict;
alter table public.journal_entries add column project_id uuid,
  add constraint entries_project_fk foreign key(org_id,project_id) references public.projects(org_id,id) on delete restrict;
create index transactions_org_project_date on public.transactions(org_id,project_id,date);
create index entries_org_project_date on public.journal_entries(org_id,project_id,date);

create function private.project_command(o uuid, action text, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  existing public.projects;
  result public.projects;
  target_id uuid := coalesce(nullif(p->>'id','')::uuid,gen_random_uuid());
  project_name text := trim(coalesce(p->>'name',''));
  project_description text := trim(coalesce(p->>'description',''));
begin
  if auth.uid() is null or coalesce(private.role_for(o),'') not in ('owner','admin','bookkeeper') then raise exception 'Bookkeeper access is required to manage projects.';end if;
  perform 1 from public.organizations where id=o for update;
  if length(project_name) not between 1 and 160 or length(project_description)>1000 then raise exception 'Enter a project name (up to 160 characters) and description (up to 1000 characters).';end if;
  select * into existing from public.projects where org_id=o and id=target_id for update;
  if exists(select 1 from public.projects where org_id=o and id<>target_id and lower(trim(name))=lower(project_name)) then raise exception 'A project with this name already exists. Select it or use a different name.';end if;
  if action='create' then
    if existing.id is not null then
      if existing.name=project_name and existing.description=project_description and existing.status='active' then return to_jsonb(existing);end if;
      raise exception 'This project already exists with different details. Reload it before editing.';
    end if;
    insert into public.projects(id,org_id,name,description) values(target_id,o,project_name,project_description) returning * into result;
    perform private.audit(o,'project.created',result.id,null,to_jsonb(result));
  elsif action='update' then
    if existing.id is null then raise exception 'Project not found in this business.';end if;
    update public.projects set name=project_name,description=project_description,status=p->>'status' where id=target_id and org_id=o returning * into result;
    perform private.audit(o,'project.updated',result.id,to_jsonb(existing),to_jsonb(result));
  else raise exception 'Unknown project action.';
  end if;
  return to_jsonb(result);
end;
$$;
create function public.project_command(org_id uuid, action text, payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.project_command(org_id,action,payload)$$;
revoke all on function private.project_command(uuid,text,jsonb), public.project_command(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.project_command(uuid,text,jsonb), public.project_command(uuid,text,jsonb) to authenticated;

-- Enforce posting rules on every path, including the original command RPC.
create function private.validate_transaction_project() returns trigger language plpgsql set search_path='' as $$
declare expected_project uuid;
begin
  if new.project_id is not null and
     (tg_op='INSERT' or new.project_id is distinct from old.project_id or (new.status='posted' and old.status='draft')) then
    if not exists(select 1 from public.projects where org_id=new.org_id and id=new.project_id and status='active') then raise exception 'Choose an active project in this business.';end if;
  end if;
  if new.kind='bill_payment' and new.status='posted' then
    select project_id into expected_project from public.transactions where org_id=new.org_id and id=new.related_id;
    if new.project_id is distinct from expected_project then raise exception 'A bill payment must use the same project as the original bill.';end if;
  end if;
  return new;
end;
$$;
create trigger validate_transaction_project before insert or update on public.transactions for each row execute function private.validate_transaction_project();

create function private.assign_journal_project() returns trigger language plpgsql set search_path='' as $$
begin
  -- The source determines the project; never trust a caller-supplied journal dimension.
  select project_id into new.project_id from public.transactions where org_id=new.org_id and id=new.transaction_id;
  return new;
end;
$$;
create trigger assign_journal_project before insert on public.journal_entries for each row execute function private.assign_journal_project();

create or replace function private.save_transaction_draft(o uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  person jsonb;
  project jsonb;
  selected_project uuid;
  bill_project uuid;
  saved jsonb;
  source public.transactions;
  previous_project uuid;
begin
  if auth.uid() is null or private.role_for(o) is null then raise exception 'Business access required.';end if;
  perform 1 from public.organizations where id=o for update;
  select project_id into previous_project from public.transactions where org_id=o and id=(p->>'id')::uuid;
  selected_project:=case when p ? 'project_id' then nullif(p->>'project_id','')::uuid else previous_project end;
  if p->'new_project' is not null and p->'new_project'<>'null'::jsonb then
    if selected_project is not null or jsonb_typeof(p->'new_project')<>'object' then raise exception 'Choose an existing project or enter a new project.';end if;
    project:=private.project_command(o,'create',p->'new_project');
    selected_project:=(project->>'id')::uuid;
  end if;
  if p->>'kind'='bill_payment' and nullif(p->>'related_id','') is not null then
    select project_id into bill_project from public.transactions where org_id=o and id=(p->>'related_id')::uuid;
    if p ? 'project_id' and selected_project is distinct from bill_project then raise exception 'A bill payment must use the same project as the original bill.';end if;
    selected_project:=bill_project;
  end if;
  if selected_project is not null and not exists(select 1 from public.projects where org_id=o and id=selected_project and status='active') then raise exception 'Choose an active project in this business. Reopen an archived project before adding entries.';end if;
  if p->'new_staff' is not null and p->'new_staff'<>'null'::jsonb then
    if p->>'kind' is distinct from 'staff_payment' or nullif(p->>'staff_id','') is not null then raise exception 'Choose either an existing or a new staff member for a staff payment.';end if;
    if jsonb_typeof(p->'new_staff')<>'object' then raise exception 'Enter the new staff details.';end if;
    person:=private.create_staff_member(o,p->'new_staff');
    p:=jsonb_set(p,'{staff_id}',person->'id');
  end if;
  saved:=private.command(o,'save_draft',p-'new_staff'-'new_project');
  update public.transactions set project_id=selected_project where org_id=o and id=(saved->>'id')::uuid returning * into source;
  if previous_project is distinct from selected_project then
    perform private.audit(o,'draft.project_assigned',source.id,jsonb_build_object('project_id',previous_project),jsonb_build_object('project_id',selected_project));
  end if;
  return to_jsonb(source);
end;
$$;
revoke all on function private.validate_transaction_project(), private.assign_journal_project() from public,anon,authenticated;

create or replace function public.business_snapshot(org_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'org',(select to_jsonb(o.*) from public.organizations o where id=org_id),
  'membership',(select to_jsonb(m.*) from public.memberships m where m.org_id=business_snapshot.org_id and user_id=auth.uid()),
  'accounts',coalesce((select jsonb_agg(a order by a.code) from public.accounts a where a.org_id=business_snapshot.org_id),'[]'),
  'contacts',coalesce((select jsonb_agg(a order by a.name) from public.contacts a where a.org_id=business_snapshot.org_id),'[]'),
  'projects',coalesce((select jsonb_agg(a order by a.name) from public.projects a where a.org_id=business_snapshot.org_id),'[]'),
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

notify pgrst, 'reload schema';
