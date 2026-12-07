-- Deleting an entry, safely.
--
-- A draft never touched the books, so deleting it just marks it deleted.
-- A posted entry is first cancelled by an exact opposite journal dated the SAME day as the
-- original (the normal reversal, with all its checks: open month, linked bill payments, bank
-- matches). Every total for every date range, project and account therefore comes out exactly
-- as if the entry had never been made. It is then marked deleted so it disappears from lists
-- and reports. Nothing is erased: the journals, receipts and an audit record stay, and a
-- deleted entry can no longer be changed or posted.
alter table public.transactions
  add column deleted_at timestamptz,
  add column deleted_by uuid references auth.users,
  add column deleted_reason text not null default '' check (length(deleted_reason) <= 500);

create or replace function private.protect_transaction() returns trigger language plpgsql set search_path='' as $$
declare
  fixed_old jsonb := to_jsonb(old) - 'status' - 'version' - 'deleted_at' - 'deleted_by' - 'deleted_reason';
  fixed_new jsonb;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Posted transactions cannot be edited or deleted. Reverse and replace them.';
    end if;
    return old;
  end if;
  if old.deleted_at is not null then
    raise exception 'This entry was deleted and can no longer be changed.';
  end if;
  if old.status <> 'draft' then
    fixed_new := to_jsonb(new) - 'status' - 'version' - 'deleted_at' - 'deleted_by' - 'deleted_reason';
    -- Allowed: posted -> reversed, and marking an already reversed entry as deleted.
    -- Every other field stays exactly as posted.
    if fixed_new <> fixed_old
       or not ((old.status = 'posted' and new.status = 'reversed')
               or (old.status = new.status and new.deleted_at is not null)) then
      raise exception 'Posted transactions cannot be edited or deleted. Reverse and replace them.';
    end if;
  end if;
  return new;
end $$;

create function private.delete_transaction(o uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  tx public.transactions;
  r text;
  why text := btrim(coalesce(p->>'reason', ''));
begin
  r := private.role_for(o);
  if auth.uid() is null or r is null then raise exception 'Business access required.'; end if;
  perform 1 from public.organizations where id = o for update;
  select * into tx from public.transactions where org_id = o and id = (p->>'id')::uuid for update;
  if tx.id is null then raise exception 'Entry not found. Reload the page.'; end if;
  if tx.deleted_at is not null then raise exception 'This entry was already deleted.'; end if;
  if length(why) > 400 then raise exception 'Keep the reason to 400 characters or fewer.'; end if;
  if tx.kind = 'staff_payment' and not private.can_payroll(o) then
    raise exception 'Staff payment access required.';
  end if;
  if tx.status = 'draft' then
    if r = 'staff' and tx.created_by <> auth.uid() then
      raise exception 'Staff can delete only their own drafts.';
    end if;
  elsif tx.status = 'posted' then
    if r = 'staff' then raise exception 'Bookkeeper access required to delete a posted entry.'; end if;
    -- Cancel it on its own date, through the standard reversal and all of its safety checks.
    perform private.command(o, 'reverse', jsonb_build_object(
      'id', tx.id,
      'date', tx.date,
      'reason', 'Deleted' || case when why <> '' then ': ' || why else '' end));
  else
    raise exception 'This entry was already cancelled (reversed or replaced by an edit), so it no longer counts in any totals.';
  end if;
  update public.transactions
     set deleted_at = now(), deleted_by = auth.uid(), deleted_reason = why
   where org_id = o and id = tx.id
   returning * into tx;
  perform private.audit(o, 'transaction.deleted', tx.id, null,
    jsonb_build_object('reason', why, 'status', tx.status, 'amount', tx.amount, 'date', tx.date,
                       'project_id', tx.project_id, 'description', tx.description, 'payee', tx.payee));
  return jsonb_build_object('id', tx.id, 'status', tx.status);
end $$;

create function public.delete_transaction(org_id uuid, payload jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select private.delete_transaction(org_id, payload) $$;
revoke all on function private.delete_transaction(uuid, jsonb), public.delete_transaction(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.delete_transaction(uuid, jsonb), public.delete_transaction(uuid, jsonb) to authenticated;
