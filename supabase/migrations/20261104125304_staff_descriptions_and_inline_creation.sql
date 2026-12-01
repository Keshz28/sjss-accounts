-- Preserve existing staff IDs and legacy references; descriptions are ordinary, non-unique text.
alter table public.staff
  add column description text not null default '' check (length(description) <= 500);
alter table public.staff alter column staff_code set default gen_random_uuid()::text;

create function private.create_staff_member(o uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  person public.staff;
  person_id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  person_name text := trim(coalesce(p->>'name', ''));
  person_description text := trim(coalesce(p->>'description', ''));
begin
  if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
  if not private.can_payroll(o) or private.role_for(o) not in ('owner', 'admin', 'bookkeeper') then
    raise exception 'Staff payment access required.';
  end if;
  perform 1 from public.organizations where id = o for update;
  if length(person_name) not between 1 and 160 then raise exception 'Enter a staff name of 1 to 160 characters.'; end if;
  if length(person_description) > 500 then raise exception 'Staff description must be 500 characters or fewer.'; end if;

  -- Repeating an interrupted request with the same ID must not create a duplicate or edit a person.
  select * into person from public.staff where org_id = o and id = person_id;
  if person.id is not null then
    if person.name <> person_name or person.description <> person_description or not person.active then
      raise exception 'This staff record already exists with different details. Select it or add a new person.';
    end if;
    return to_jsonb(person);
  end if;
  insert into public.staff(id, org_id, name, description)
    values(person_id, o, person_name, person_description) returning * into person;
  perform private.audit(o, 'staff.created', person.id, null, to_jsonb(person));
  return to_jsonb(person);
end;
$$;

create function private.save_transaction_draft(o uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare person jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to continue.'; end if;
  if p->'new_staff' is not null and p->'new_staff' <> 'null'::jsonb then
    if p->>'kind' is distinct from 'staff_payment' or nullif(p->>'staff_id', '') is not null then
      raise exception 'Choose either an existing or a new staff member for a staff payment.';
    end if;
    if jsonb_typeof(p->'new_staff') <> 'object' then raise exception 'Enter the new staff details.'; end if;
    person := private.create_staff_member(o, p->'new_staff');
    p := jsonb_set(p, '{staff_id}', person->'id');
  end if;
  -- Any draft/account/period/version failure rolls back staff creation and its audit event too.
  return private.command(o, 'save_draft', p - 'new_staff');
end;
$$;

create function public.create_staff_member(org_id uuid, payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.create_staff_member(org_id, payload)
$$;
create function public.save_transaction_draft(org_id uuid, payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.save_transaction_draft(org_id, payload)
$$;

revoke all on function private.create_staff_member(uuid, jsonb), private.save_transaction_draft(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.create_staff_member(uuid, jsonb), public.save_transaction_draft(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.create_staff_member(uuid, jsonb), private.save_transaction_draft(uuid, jsonb) to authenticated;
grant execute on function public.create_staff_member(uuid, jsonb), public.save_transaction_draft(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
