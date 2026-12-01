-- One receipt often covers several items. Each transaction line (split) can now carry an
-- optional item name, and lines keep the order they were entered in.
alter table public.transaction_splits
  add column item text not null default '' check (length(item) <= 160),
  add column position int not null default 0 check (position between 0 and 49);

-- Saving a draft still goes through private.save_transaction_draft and private.command, which
-- validate access, accounts, amounts and periods exactly as before. Afterwards the freshly
-- written lines (the same accounts, amounts and sides) are replaced by identical lines that
-- also hold the item name and position. Drafts only: posted entries are never touched.
create function private.save_transaction_draft_with_items(o uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved jsonb;
  n uuid;
begin
  saved := private.save_transaction_draft(o, p);
  n := (saved->>'id')::uuid;
  if not exists (select 1 from public.transactions where org_id = o and id = n and status = 'draft') then
    raise exception 'This entry changed or was posted. Reload before editing.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p->'splits') s
    where length(btrim(coalesce(s->>'item', ''))) > 160
  ) then
    raise exception 'Keep each item name to 160 characters or fewer.';
  end if;
  delete from public.transaction_splits where org_id = o and transaction_id = n;
  insert into public.transaction_splits(org_id, transaction_id, account_id, amount, side, item, position)
  select o, n, (s->>'account_id')::uuid, (s->>'amount')::bigint, s->>'side',
         btrim(coalesce(s->>'item', '')), (i - 1)::int
  from jsonb_array_elements(p->'splits') with ordinality as x(s, i);
  if exists (select 1 from public.transaction_splits where org_id = o and transaction_id = n and item <> '') then
    perform private.audit(o, 'draft.items_saved', n, null,
      (select jsonb_agg(jsonb_build_object('item', item, 'account_id', account_id, 'amount', amount) order by position)
       from public.transaction_splits where org_id = o and transaction_id = n));
  end if;
  return saved;
end
$$;

create or replace function public.save_transaction_draft(org_id uuid, payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.save_transaction_draft_with_items(org_id, payload)
$$;

revoke all on function private.save_transaction_draft_with_items(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.save_transaction_draft_with_items(uuid, jsonb) to authenticated;
