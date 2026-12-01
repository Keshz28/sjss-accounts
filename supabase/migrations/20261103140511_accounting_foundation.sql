-- Monetary columns are exact integer minor units. Only audited RPCs may write financial tables.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
create domain public.minor_amount as bigint check (value between 0 and 999999999999);
create table public.organizations (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 2 and 120),
 country text not null default 'Malaysia', currency text not null default 'MYR' check(currency ~ '^[A-Z]{3}$'), precision int not null default 2 check(precision between 0 and 4),
 timezone text not null default 'Asia/Kuala_Lumpur', basis text not null default 'cash' check(basis in ('cash','accrual')),
 legal_setup text not null default '', tax_setup text not null default '', confirmed boolean not null default false,
 retention_months int check(retention_months between 1 and 1200), created_at timestamptz not null default now()
);
create table public.memberships (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 user_id uuid not null references auth.users on delete restrict, role text not null check(role in ('owner','admin','bookkeeper','staff')),
 payroll_access boolean not null default false, unique(org_id,user_id)
);
create index memberships_user on public.memberships(user_id,org_id);
create table public.accounts (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 code text not null check(length(code) between 1 and 20), name text not null check(length(name) between 1 and 120),
 type text not null check(type in ('asset','liability','equity','income','expense')), is_cash boolean not null default false,
 active boolean not null default true, unique(org_id,id), unique(org_id,code), check(not is_cash or type='asset')
);
create table public.contacts (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 name text not null check(length(name) between 1 and 160), kind text not null check(kind in ('vendor','customer','other')), unique(org_id,id)
);
create table public.staff (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 name text not null check(length(name) between 1 and 160), staff_code text not null check(length(staff_code) between 1 and 40), active boolean not null default true,
 unique(org_id,id), unique(org_id,staff_code)
);
create table public.transactions (
 id uuid primary key, org_id uuid not null references public.organizations on delete restrict,
 kind text not null check(kind in ('expense','income','staff_payment','transfer','contribution','drawing','refund','credit_note','bill','bill_payment','adjustment')),
 date date not null, description text not null check(length(description) between 2 and 500), payee text not null default '',
 contact_id uuid, staff_id uuid, payment_account_id uuid, payment_method text not null check(payment_method in ('cash','bank_transfer','card','other','unpaid')),
 reference text not null default '' check(length(reference)<=100), currency text not null, amount public.minor_amount not null check(amount>0), tax_amount public.minor_amount not null default 0,
 tax_code text not null default '', tax_rate text not null default '', notes text not null default '', tags text not null default '',
 status text not null default 'draft' check(status in ('draft','posted','reversed')),
 created_by uuid not null references auth.users, created_at timestamptz not null default now(), version int not null default 1,
 related_id uuid, due_date date, unique(org_id,id), check(tax_amount<=amount),
 foreign key(org_id,contact_id) references public.contacts(org_id,id) on delete restrict,
 foreign key(org_id,staff_id) references public.staff(org_id,id) on delete restrict,
 foreign key(org_id,payment_account_id) references public.accounts(org_id,id) on delete restrict,
 foreign key(org_id,related_id) references public.transactions(org_id,id) on delete restrict
);
create index transactions_org_date on public.transactions(org_id,date desc,id);
create index transactions_staff on public.transactions(org_id,staff_id);
create index transactions_contact on public.transactions(org_id,contact_id);
create index transactions_related on public.transactions(org_id,related_id);
create index transactions_payment on public.transactions(org_id,payment_account_id);
create table public.transaction_splits (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, transaction_id uuid not null, account_id uuid not null,
 amount public.minor_amount not null check(amount>0), side text not null check(side in ('debit','credit')), unique(org_id,id),
 foreign key(org_id,transaction_id) references public.transactions(org_id,id) on delete restrict,
 foreign key(org_id,account_id) references public.accounts(org_id,id) on delete restrict
);
create index splits_transaction on public.transaction_splits(org_id,transaction_id);
create table public.payroll (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, transaction_id uuid not null unique, staff_id uuid not null,
 period_start date not null, period_end date not null check(period_end>=period_start), gross public.minor_amount not null check(gross>0),
 additions public.minor_amount not null, reimbursements public.minor_amount not null, deductions public.minor_amount not null, employer public.minor_amount not null,
 net public.minor_amount not null check(net>0), expense_account_id uuid not null, liability_account_id uuid not null, statutory_note text not null default '',
 check(net=gross+additions+reimbursements-deductions), unique(org_id,id),
 foreign key(org_id,transaction_id) references public.transactions(org_id,id) on delete restrict,
 foreign key(org_id,staff_id) references public.staff(org_id,id) on delete restrict,
 foreign key(org_id,expense_account_id) references public.accounts(org_id,id) on delete restrict,
 foreign key(org_id,liability_account_id) references public.accounts(org_id,id) on delete restrict
);
create table public.journal_entries (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, transaction_id uuid not null, date date not null, description text not null,
 reversal_of uuid unique, created_at timestamptz not null default now(), unique(org_id,id),
 foreign key(org_id,transaction_id) references public.transactions(org_id,id) on delete restrict,
 foreign key(org_id,reversal_of) references public.journal_entries(org_id,id) on delete restrict
);
create unique index journal_original_once on public.journal_entries(transaction_id) where reversal_of is null;
create index entries_org_date on public.journal_entries(org_id,date,id);
create table public.journal_lines (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, entry_id uuid not null, account_id uuid not null,
 debit public.minor_amount not null default 0, credit public.minor_amount not null default 0,
 check((debit>0 and credit=0) or (credit>0 and debit=0)), unique(org_id,id),
 foreign key(org_id,entry_id) references public.journal_entries(org_id,id) on delete restrict,
 foreign key(org_id,account_id) references public.accounts(org_id,id) on delete restrict
);
create index lines_entry on public.journal_lines(org_id,entry_id);
create index lines_account on public.journal_lines(org_id,account_id);
create table public.attachments (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, transaction_id uuid not null, path text not null unique,
 filename text not null check(length(filename)<=160), mime text not null check(mime in ('application/pdf','image/jpeg','image/png')),
 size int not null check(size between 1 and 3145728), created_at timestamptz not null default now(), unique(org_id,id),
 foreign key(org_id,transaction_id) references public.transactions(org_id,id) on delete restrict,
 check(path like org_id::text || '/' || transaction_id::text || '/%')
);
create index attachments_transaction on public.attachments(org_id,transaction_id);
create table public.bank_statement_lines (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, account_id uuid not null, date date not null,
 description text not null check(length(description)<=500), reference text not null default '', amount bigint not null check(amount<>0 and abs(amount)<=999999999999),
 fingerprint text not null, created_at timestamptz not null default now(), unique(org_id,id), unique(org_id,account_id,fingerprint),
 foreign key(org_id,account_id) references public.accounts(org_id,id) on delete restrict
);
create index bank_org_date on public.bank_statement_lines(org_id,date);
create table public.reconciliations (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, bank_line_id uuid not null unique, journal_line_id uuid not null unique,
 created_at timestamptz not null default now(), unique(org_id,id),
 foreign key(org_id,bank_line_id) references public.bank_statement_lines(org_id,id) on delete restrict,
 foreign key(org_id,journal_line_id) references public.journal_lines(org_id,id) on delete restrict
);
create table public.periods (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 month date not null check(extract(day from month)=1), closed boolean not null, reason text not null check(length(reason)>=3),unique(org_id,month)
);
create table public.audit_events (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations on delete restrict,
 actor uuid not null references auth.users, action text not null, record_id uuid not null, before_value jsonb, after_value jsonb, created_at timestamptz not null default now()
);
create index audit_org_time on public.audit_events(org_id,created_at desc);

-- Authorization is read from live membership rows, never user-editable JWT metadata.
create function private.role_for(o uuid) returns text language sql stable security definer set search_path='' as $$
 select role from public.memberships where org_id=o and user_id=(select auth.uid())
$$;
create function private.can_payroll(o uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select role in ('owner','admin') or (role='bookkeeper' and payroll_access) from public.memberships where org_id=o and user_id=(select auth.uid())),false)
$$;
create function private.can_read_transaction(o uuid,t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.transactions where org_id=o and id=t and private.role_for(o) is not null and
 ((private.role_for(o)='staff' and created_by=(select auth.uid()) and status='draft' and kind='expense') or
 (private.role_for(o)<>'staff' and (kind<>'staff_payment' or private.can_payroll(o)))))
$$;
create function private.audit(o uuid,a text,r uuid,b jsonb,n jsonb) returns void language sql security definer set search_path='' as $$
 insert into public.audit_events(org_id,actor,action,record_id,before_value,after_value) values(o,auth.uid(),a,r,b,n)
$$;
create function private.assert_open(o uuid,d date) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.organizations where id=o for update;
 if exists(select 1 from public.periods where org_id=o and month=date_trunc('month',d)::date and closed) then raise exception 'This accounting period is closed. An owner or admin must reopen it with a reason.'; end if;
end $$;
create function private.immutable() returns trigger language plpgsql set search_path='' as $$begin raise exception 'Posted journals and audit records are append-only. Use a reversal.'; end$$;
create trigger immutable_entries before update or delete on public.journal_entries for each row execute function private.immutable();
create trigger immutable_lines before update or delete on public.journal_lines for each row execute function private.immutable();
create trigger immutable_audit before update or delete on public.audit_events for each row execute function private.immutable();
create function private.protect_transaction() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status<>'draft' then
  if tg_op='DELETE' or not (old.status='posted' and new.status='reversed' and (to_jsonb(new)-'status'-'version')=(to_jsonb(old)-'status'-'version')) then
   raise exception 'Posted transactions cannot be edited or deleted. Reverse and replace them.';
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;return new;
end$$;
create trigger protect_transaction before update or delete on public.transactions for each row execute function private.protect_transaction();
create function private.check_balance() returns trigger language plpgsql set search_path='' as $$
declare e uuid; d numeric; c numeric; n int;
begin
 if tg_table_name='journal_entries' then e:=new.id;else e:=new.entry_id;end if;
 select coalesce(sum(debit),0),coalesce(sum(credit),0),count(*) into d,c,n from public.journal_lines where entry_id=e;
 if n<2 or d=0 or d<>c then raise exception 'Journal must contain at least two lines with equal positive debits and credits.';end if;
 return null;
end$$;
create constraint trigger balance_entry after insert on public.journal_entries deferrable initially deferred for each row execute function private.check_balance();
create constraint trigger balance_lines after insert on public.journal_lines deferrable initially deferred for each row execute function private.check_balance();

-- All tenant tables have RLS and explicit read privileges. Writes are only via validated RPCs.
do $$declare t text;begin
 foreach t in array array['organizations','memberships','accounts','contacts','staff','transactions','transaction_splits','payroll','journal_entries','journal_lines','attachments','bank_statement_lines','reconciliations','periods','audit_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end$$;
create policy org_read on public.organizations for select to authenticated using(private.role_for(id) is not null);
create policy member_read on public.memberships for select to authenticated using(user_id=auth.uid() or private.role_for(org_id) in ('owner','admin'));
create policy account_read on public.accounts for select to authenticated using(private.role_for(org_id) is not null);
create policy contact_read on public.contacts for select to authenticated using(private.role_for(org_id) is not null);
create policy staff_read on public.staff for select to authenticated using(private.can_payroll(org_id));
create policy transaction_read on public.transactions for select to authenticated using(private.can_read_transaction(org_id,id));
create policy split_read on public.transaction_splits for select to authenticated using(private.can_read_transaction(org_id,transaction_id));
create policy payroll_read on public.payroll for select to authenticated using(private.can_payroll(org_id));
create policy entry_read on public.journal_entries for select to authenticated using(private.role_for(org_id) in ('owner','admin','bookkeeper'));
create policy line_read on public.journal_lines for select to authenticated using(private.role_for(org_id) in ('owner','admin','bookkeeper'));
create policy attachment_read on public.attachments for select to authenticated using(private.can_read_transaction(org_id,transaction_id));
create policy bank_read on public.bank_statement_lines for select to authenticated using(private.role_for(org_id) in ('owner','admin','bookkeeper'));
create policy reconciliation_read on public.reconciliations for select to authenticated using(private.role_for(org_id) in ('owner','admin','bookkeeper'));
create policy period_read on public.periods for select to authenticated using(private.role_for(org_id) is not null);
create policy audit_read on public.audit_events for select to authenticated using(private.role_for(org_id) in ('owner','admin'));

-- One explicitly granted command API. Privileged implementation is in an unexposed schema.
create function private.command(o uuid,action text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 r text; org public.organizations; tx public.transactions; oldtx public.transactions; s jsonb; pp jsonb; a public.accounts;
 n uuid; e uuid; original uuid; total bigint; d bigint; c bigint; gross bigint; adds bigint; reimb bigint; deduct bigint; emp bigint;
 before_json jsonb; out_json jsonb; bank public.bank_statement_lines; jl public.journal_lines; cnt int:=0; skipped int:=0; target public.transactions;
begin
 if auth.uid() is null then raise exception 'Sign in to continue.';end if;
 if action='create_org' then
  insert into public.organizations(name,country,currency,precision,timezone,basis,legal_setup,tax_setup,confirmed,retention_months)
  values(p->>'name',p->>'country',p->>'currency',(p->>'precision')::int,p->>'timezone',p->>'basis',coalesce(p->>'legal_setup',''),coalesce(p->>'tax_setup',''),coalesce((p->>'confirmed')::boolean,false),(p->>'retention_months')::int) returning * into org;
  insert into public.memberships(org_id,user_id,role,payroll_access) values(org.id,auth.uid(),'owner',true);
  insert into public.accounts(org_id,code,name,type,is_cash) values
   (org.id,'1000','Cash on hand','asset',true),(org.id,'1010','Business bank','asset',true),(org.id,'1200','Equipment and capital assets','asset',false),
   (org.id,'2000','Accounts payable','liability',false),(org.id,'2100','Staff deductions payable','liability',false),
   (org.id,'3000','Owner capital','equity',false),(org.id,'3100','Owner drawings','equity',false),
   (org.id,'4000','Sales and services','income',false),(org.id,'5000','Supplies and purchases','expense',false),
   (org.id,'5100','Rent and utilities','expense',false),(org.id,'5200','Transport and travel','expense',false),
   (org.id,'5300','Staff costs','expense',false),(org.id,'5400','Other operating expenses','expense',false);
  perform private.audit(org.id,'organization.created',org.id,null,to_jsonb(org));return to_jsonb(org);
 end if;
 select * into org from public.organizations where id=o for update;
 r:=private.role_for(o);
 if r is null then raise exception 'You do not have access to this business.';end if;
 if action='settings' then
  if r not in ('owner','admin') then raise exception 'Owner or admin access required.';end if;
  if exists(select 1 from public.transactions where org_id=o) and (org.currency<>p->>'currency' or org.precision<>(p->>'precision')::int) then raise exception 'Currency cannot change after transactions exist.';end if;
  update public.organizations set name=p->>'name',country=p->>'country',currency=p->>'currency',precision=(p->>'precision')::int,timezone=p->>'timezone',basis=p->>'basis',legal_setup=p->>'legal_setup',tax_setup=p->>'tax_setup',confirmed=(p->>'confirmed')::boolean,retention_months=(p->>'retention_months')::int where id=o returning to_jsonb(organizations.*) into out_json;
  perform private.audit(o,'settings.updated',o,to_jsonb(org),out_json);return out_json;
 elsif action='member' then
  if r<>'owner' then raise exception 'Only the owner can manage access.';end if;
  if (p->>'user_id')::uuid=auth.uid() or exists(select 1 from public.memberships where org_id=o and user_id=(p->>'user_id')::uuid and role='owner') then raise exception 'Owner access cannot be changed here.';end if;
  if p->>'role' not in ('admin','bookkeeper','staff') then raise exception 'Invalid role.';end if;
  select to_jsonb(m.*) into before_json from public.memberships m where org_id=o and user_id=(p->>'user_id')::uuid;
  insert into public.memberships(org_id,user_id,role,payroll_access) values(o,(p->>'user_id')::uuid,p->>'role',coalesce((p->>'payroll_access')::boolean,false))
  on conflict(org_id,user_id) do update set role=excluded.role,payroll_access=excluded.payroll_access returning to_jsonb(memberships.*) into out_json;
  perform private.audit(o,'membership.updated',(p->>'user_id')::uuid,before_json,out_json);return out_json;
 elsif action='remove_member' then
  if r<>'owner' then raise exception 'Only the owner can revoke access.';end if;
  if exists(select 1 from public.memberships where org_id=o and user_id=(p->>'user_id')::uuid and role='owner') then raise exception 'Owner access cannot be removed here.';end if;
  delete from public.memberships where org_id=o and user_id=(p->>'user_id')::uuid returning to_jsonb(memberships.*) into before_json;
  if before_json is null then raise exception 'Member not found.';end if;
  perform private.audit(o,'membership.removed',(p->>'user_id')::uuid,before_json,null);return jsonb_build_object('removed',true);
 elsif action='account' then
  if r not in ('owner','admin') then raise exception 'Owner or admin access required.';end if;
  insert into public.accounts(org_id,code,name,type,is_cash) values(o,p->>'code',p->>'name',p->>'type',coalesce((p->>'is_cash')::boolean,false)) returning id,to_jsonb(accounts.*) into n,out_json;
  perform private.audit(o,'account.created',n,null,out_json);return out_json;
 elsif action='contact' then
  if r='staff' then raise exception 'Bookkeeper access required.';end if;
  insert into public.contacts(org_id,name,kind) values(o,p->>'name',p->>'kind') returning id,to_jsonb(contacts.*) into n,out_json;
  perform private.audit(o,'contact.created',n,null,out_json);return out_json;
 elsif action='staff' then
  if not private.can_payroll(o) or r='staff' then raise exception 'Staff payment access required.';end if;
  insert into public.staff(org_id,name,staff_code) values(o,p->>'name',p->>'staff_code') returning id,to_jsonb(staff.*) into n,out_json;
  perform private.audit(o,'staff.created',n,null,out_json);return out_json;
 elsif action='period' then
  if r not in ('owner','admin') then raise exception 'Owner or admin access required.';end if;
  if length(trim(p->>'reason'))<3 then raise exception 'Give a reason for closing or reopening this month.';end if;
  select to_jsonb(x.*) into before_json from public.periods x where org_id=o and month=(p->>'month')::date;
  insert into public.periods(org_id,month,closed,reason) values(o,(p->>'month')::date,(p->>'closed')::boolean,p->>'reason') on conflict(org_id,month) do update set closed=excluded.closed,reason=excluded.reason returning id,to_jsonb(periods.*) into n,out_json;
  perform private.audit(o,'period.changed',n,before_json,out_json);return out_json;
 elsif action='save_draft' then
  n:=(p->>'id')::uuid;
  select * into oldtx from public.transactions where id=n and org_id=o for update;
  if oldtx.id is not null and (oldtx.status<>'draft' or oldtx.version is distinct from (p->>'version')::int) then raise exception 'This entry changed or was posted. Reload before editing.';end if;
  if r='staff' and ((oldtx.id is not null and oldtx.created_by<>auth.uid()) or p->>'kind'<>'expense') then raise exception 'Staff can prepare their own expense drafts only.';end if;
  if p->>'kind'='staff_payment' and not private.can_payroll(o) then raise exception 'Staff payment access required.';end if;
  if oldtx.kind='staff_payment' and not private.can_payroll(o) then raise exception 'Staff payment access required.';end if;
  perform private.assert_open(o,(p->>'date')::date);
  if jsonb_array_length(p->'splits') not between 1 and 50 then raise exception 'Provide 1 to 50 splits.';end if;
  total:=0;
  for s in select * from jsonb_array_elements(p->'splits') loop
   if (s->>'amount') !~ '^[0-9]+$' or (s->>'amount')::bigint<=0 then raise exception 'Amounts must be positive minor units.';end if;
   total:=total+(s->>'amount')::bigint;
   if not exists(select 1 from public.accounts where id=(s->>'account_id')::uuid and org_id=o and active) then raise exception 'Invalid account.';end if;
  end loop;
  if p->>'kind'='staff_payment' then
   pp:=p->'payroll';gross:=(pp->>'gross')::bigint;adds:=(pp->>'additions')::bigint;reimb:=(pp->>'reimbursements')::bigint;deduct:=(pp->>'deductions')::bigint;emp:=(pp->>'employer')::bigint;
   total:=gross+adds+reimb-deduct;
  elsif p->>'kind'='adjustment' then
   select sum((value->>'amount')::bigint) into total from jsonb_array_elements(p->'splits') where value->>'side'='debit';
  end if;
  if total is null or total<=0 then raise exception 'Amount must be positive.';end if;
  if oldtx.id is not null then
   before_json:=jsonb_build_object('transaction',to_jsonb(oldtx),'splits',(select jsonb_agg(x) from public.transaction_splits x where transaction_id=n),'payroll',(select to_jsonb(x) from public.payroll x where transaction_id=n));
  end if;
  if oldtx.id is null then
   insert into public.transactions(id,org_id,kind,date,description,payee,contact_id,staff_id,payment_account_id,payment_method,reference,currency,amount,tax_amount,tax_code,tax_rate,notes,tags,created_by,related_id,due_date)
   values(n,o,p->>'kind',(p->>'date')::date,p->>'description',coalesce(p->>'payee',''),nullif(p->>'contact_id','')::uuid,nullif(p->>'staff_id','')::uuid,nullif(p->>'payment_account_id','')::uuid,p->>'payment_method',p->>'reference',org.currency,total,(p->>'tax_amount')::bigint,p->>'tax_code',p->>'tax_rate',p->>'notes',p->>'tags',auth.uid(),nullif(p->>'related_id','')::uuid,nullif(p->>'due_date','')::date) returning * into tx;
  else
   update public.transactions set kind=p->>'kind',date=(p->>'date')::date,description=p->>'description',payee=coalesce(p->>'payee',''),contact_id=nullif(p->>'contact_id','')::uuid,staff_id=nullif(p->>'staff_id','')::uuid,payment_account_id=nullif(p->>'payment_account_id','')::uuid,payment_method=p->>'payment_method',reference=p->>'reference',amount=total,tax_amount=(p->>'tax_amount')::bigint,tax_code=p->>'tax_code',tax_rate=p->>'tax_rate',notes=p->>'notes',tags=p->>'tags',version=version+1,related_id=nullif(p->>'related_id','')::uuid,due_date=nullif(p->>'due_date','')::date where id=n returning * into tx;
   delete from public.transaction_splits where transaction_id=n;
   delete from public.payroll where transaction_id=n;
  end if;
  for s in select * from jsonb_array_elements(p->'splits') loop
   insert into public.transaction_splits(org_id,transaction_id,account_id,amount,side) values(o,n,(s->>'account_id')::uuid,(s->>'amount')::bigint,s->>'side');
  end loop;
  if tx.kind='staff_payment' then
   insert into public.payroll(org_id,transaction_id,staff_id,period_start,period_end,gross,additions,reimbursements,deductions,employer,net,expense_account_id,liability_account_id,statutory_note)
   values(o,n,tx.staff_id,(pp->>'period_start')::date,(pp->>'period_end')::date,gross,adds,reimb,deduct,emp,total,(pp->>'expense_account_id')::uuid,(pp->>'liability_account_id')::uuid,coalesce(pp->>'statutory_note',''));
  end if;
  perform private.audit(o,'draft.saved',n,before_json,jsonb_build_object('transaction',to_jsonb(tx),'splits',(select jsonb_agg(x) from public.transaction_splits x where transaction_id=n),'payroll',(select to_jsonb(x) from public.payroll x where transaction_id=n)));return to_jsonb(tx);
 elsif action in ('post','reverse') then
  if r='staff' then raise exception 'Bookkeeper access required to post.';end if;
  select * into tx from public.transactions where id=(p->>'id')::uuid and org_id=o for update;
  if tx.id is null then raise exception 'Transaction not found.';end if;
  if tx.kind='staff_payment' and not private.can_payroll(o) then raise exception 'Staff payment access required.';end if;
  if action='reverse' then
   if tx.status<>'posted' then raise exception 'Only posted entries can be reversed once.';end if;
   if length(trim(coalesce(p->>'reason','')))<3 then raise exception 'Give a reason for the reversal.';end if;
   if (p->>'date')::date<tx.date then raise exception 'A reversal cannot predate the original.';end if;
   perform private.assert_open(o,(p->>'date')::date);
   if exists(select 1 from public.transactions where related_id=tx.id and status='posted') then raise exception 'Reverse the linked bill payment first.';end if;
   select id into original from public.journal_entries where transaction_id=tx.id and reversal_of is null;
   if exists(select 1 from public.reconciliations x join public.journal_lines l on l.id=x.journal_line_id where l.entry_id=original) then raise exception 'Unmatch the bank reconciliation with a reason before reversing.';end if;
   insert into public.journal_entries(org_id,transaction_id,date,description,reversal_of) values(o,tx.id,(p->>'date')::date,case when tx.kind='staff_payment' then 'Reversal: Staff payment' else 'Reversal: '||tx.description end,original) returning id into e;
   insert into public.journal_lines(org_id,entry_id,account_id,debit,credit) select o,e,account_id,credit,debit from public.journal_lines where entry_id=original;
   update public.transactions set status='reversed',version=version+1 where id=tx.id;
   perform private.audit(o,'transaction.reversed',tx.id,to_jsonb(tx),jsonb_build_object('entry_id',e,'reason',p->>'reason','date',p->>'date'));return jsonb_build_object('id',tx.id);
  end if;
  if tx.status<>'draft' or tx.version is distinct from (p->>'version')::int then raise exception 'Entry changed or was already posted. Reload it.';end if;
  perform private.assert_open(o,tx.date);
  if tx.reference<>'' and exists(select 1 from public.transactions where org_id=o and id<>tx.id and status='posted' and reference=tx.reference and payee=tx.payee) then raise exception 'Duplicate payee/reference. Review the existing entry before posting.';end if;
  select * into a from public.accounts where org_id=o and id=tx.payment_account_id and active;
  if tx.kind<>'adjustment' and (a.id is null or (tx.kind='bill' and a.type<>'liability') or (tx.kind<>'bill' and not a.is_cash)) then raise exception 'Select a valid cash/bank account, or liability for a bill.';end if;
  if tx.kind='bill_payment' then
   select * into target from public.transactions where org_id=o and id=tx.related_id for update;
   if target.id is null or target.kind<>'bill' or target.status<>'posted' or tx.date<target.date or tx.amount<>target.amount then raise exception 'Link a posted bill and pay its full outstanding amount on or after the bill date.';end if;
   if exists(select 1 from public.transactions where related_id=target.id and status='posted' and id<>tx.id) then raise exception 'This bill is already paid.';end if;
   if exists(select 1 from public.transaction_splits where transaction_id=tx.id and account_id<>target.payment_account_id) then raise exception 'Payment must clear the original bill payable account.';end if;
  end if;
  insert into public.journal_entries(org_id,transaction_id,date,description) values(o,tx.id,tx.date,case when tx.kind='staff_payment' then 'Staff payment' else tx.description end) returning id into e;
  if tx.kind='staff_payment' then
   select to_jsonb(x.*) into pp from public.payroll x where transaction_id=tx.id;
   if pp is null then raise exception 'Complete the staff payment breakdown.';end if;
   if not exists(select 1 from public.accounts where org_id=o and id=(pp->>'expense_account_id')::uuid and type='expense' and active) or not exists(select 1 from public.accounts where org_id=o and id=(pp->>'liability_account_id')::uuid and type='liability' and active) then raise exception 'Invalid staff payment expense/liability account.';end if;
   if not exists(select 1 from public.staff where org_id=o and id=tx.staff_id and active) then raise exception 'Select an active staff member.';end if;
   total:=(pp->>'gross')::bigint+(pp->>'additions')::bigint+(pp->>'reimbursements')::bigint+(pp->>'employer')::bigint;
   c:=(pp->>'deductions')::bigint+(pp->>'employer')::bigint;
   insert into public.journal_lines(org_id,entry_id,account_id,debit,credit) values(o,e,(pp->>'expense_account_id')::uuid,total,0),(o,e,tx.payment_account_id,0,tx.amount);
   if c>0 then insert into public.journal_lines(org_id,entry_id,account_id,debit,credit) values(o,e,(pp->>'liability_account_id')::uuid,0,c);end if;
  else
   for s in select to_jsonb(x.*) from public.transaction_splits x where transaction_id=tx.id loop
    select * into a from public.accounts where org_id=o and id=(s->>'account_id')::uuid and active;
    if a.id is null then raise exception 'Account is unavailable.';end if;
    if (tx.kind in ('expense','bill','refund') and (a.type not in ('expense','asset') or a.is_cash)) or (tx.kind in ('income','credit_note') and a.type<>'income') or (tx.kind in ('contribution','drawing') and a.type<>'equity') or (tx.kind='bill_payment' and a.type<>'liability') or (tx.kind='transfer' and (not a.is_cash or a.id=tx.payment_account_id)) then raise exception 'The selected account is not appropriate for this transaction type.';end if;
    d:=0;c:=0;
    if tx.kind in ('income','contribution','refund') or (tx.kind='adjustment' and s->>'side'='credit') then c:=(s->>'amount')::bigint;else d:=(s->>'amount')::bigint;end if;
    insert into public.journal_lines(org_id,entry_id,account_id,debit,credit) values(o,e,a.id,d,c);
   end loop;
   if tx.kind<>'adjustment' then
    insert into public.journal_lines(org_id,entry_id,account_id,debit,credit) values(o,e,tx.payment_account_id,case when tx.kind in ('income','contribution','refund') then tx.amount else 0 end,case when tx.kind in ('income','contribution','refund') then 0 else tx.amount end);
   end if;
  end if;
  select sum(debit),sum(credit),count(*) into d,c,cnt from public.journal_lines where entry_id=e;
  if d is null or d<>c or cnt<2 then raise exception 'Journal is unbalanced. Nothing has been posted.';end if;
  if tx.kind='adjustment' then
   select coalesce(sum(l.debit-l.credit) filter(where ac.is_cash),0),coalesce(sum(l.debit-l.credit) filter(where ac.type in ('income','expense')),0)
   into d,c from public.journal_lines l join public.accounts ac on ac.id=l.account_id where l.entry_id=e;
   if d<>0 and c<>0 and d<>-c then raise exception 'Separate cash income/expense adjustments from asset or liability adjustments so cash reporting is unambiguous.';end if;
  end if;
  update public.transactions set status='posted',version=version+1 where id=tx.id;
  perform private.audit(o,'transaction.posted',tx.id,to_jsonb(tx),jsonb_build_object('entry_id',e,'debit',d,'credit',c));return jsonb_build_object('id',tx.id);
 elsif action='attachment' then
  if not private.can_read_transaction(o,(p->>'transaction_id')::uuid) then raise exception 'Transaction access required.';end if;
  if not exists(select 1 from storage.objects where bucket_id='receipts' and name=p->>'path') then raise exception 'Upload the document before linking it.';end if;
  insert into public.attachments(org_id,transaction_id,path,filename,mime,size) values(o,(p->>'transaction_id')::uuid,p->>'path',p->>'filename',p->>'mime',(p->>'size')::int) returning id,to_jsonb(attachments.*) into n,out_json;
  perform private.audit(o,'attachment.added',n,null,out_json);return out_json;
 elsif action='import_bank' then
  if r='staff' then raise exception 'Bookkeeper access required.';end if;
  if not exists(select 1 from public.accounts where org_id=o and id=(p->>'account_id')::uuid and is_cash and active) then raise exception 'Select a cash/bank account.';end if;
  if jsonb_array_length(p->'rows') not between 1 and 1000 then raise exception 'Import 1 to 1000 rows per batch.';end if;
  for s in select * from jsonb_array_elements(p->'rows') loop
   -- Fingerprint is recomputed in the database, never trusted from the browser.
   insert into public.bank_statement_lines(org_id,account_id,date,description,reference,amount,fingerprint)
   values(o,(p->>'account_id')::uuid,(s->>'date')::date,trim(s->>'description'),trim(coalesce(s->>'reference','')),(s->>'amount')::bigint,
    md5(jsonb_build_array((s->>'date')::date::text,lower(trim(s->>'description')),lower(trim(coalesce(s->>'reference',''))),((s->>'amount')::bigint)::text)::text))
   on conflict(org_id,account_id,fingerprint) do nothing;
   if found then cnt:=cnt+1;else skipped:=skipped+1;end if;
  end loop;
  perform private.audit(o,'bank.imported',(p->>'account_id')::uuid,null,jsonb_build_object('imported',cnt,'duplicates_skipped',skipped));return jsonb_build_object('imported',cnt,'duplicates_skipped',skipped);
 elsif action='match' then
  if r='staff' then raise exception 'Bookkeeper access required.';end if;
  select * into bank from public.bank_statement_lines where org_id=o and id=(p->>'bank_line_id')::uuid for update;
  select * into jl from public.journal_lines where org_id=o and id=(p->>'journal_line_id')::uuid for update;
  if bank.id is null or jl.id is null or bank.account_id<>jl.account_id or bank.amount<>jl.debit-jl.credit then raise exception 'Match requires the same account and exact signed amount.';end if;
  select t.* into tx from public.transactions t join public.journal_entries je on je.transaction_id=t.id where je.id=jl.entry_id and je.reversal_of is null;
  if tx.id is null or tx.status<>'posted' then raise exception 'Only active posted entries can be reconciled.';end if;
  perform private.assert_open(o,bank.date);perform private.assert_open(o,tx.date);
  insert into public.reconciliations(org_id,bank_line_id,journal_line_id) values(o,bank.id,jl.id) returning id,to_jsonb(reconciliations.*) into n,out_json;
  perform private.audit(o,'bank.matched',n,null,out_json);return out_json;
 elsif action='unmatch' then
  if r not in ('owner','admin') then raise exception 'Owner or admin access required.';end if;
  if length(trim(coalesce(p->>'reason','')))<3 then raise exception 'Give a reason for unmatching.';end if;
  select to_jsonb(x.*) into before_json from public.reconciliations x where org_id=o and id=(p->>'id')::uuid;
  if before_json is null then raise exception 'Match not found.';end if;
  select * into bank from public.bank_statement_lines where id=(before_json->>'bank_line_id')::uuid;
  perform private.assert_open(o,bank.date);
  perform private.assert_open(o,(select je.date from public.journal_entries je join public.journal_lines l on l.entry_id=je.id where l.id=(before_json->>'journal_line_id')::uuid));
  delete from public.reconciliations where id=(p->>'id')::uuid;
  perform private.audit(o,'bank.unmatched',(p->>'id')::uuid,before_json,p);return p;
 end if;
 raise exception 'Unknown command.';
end$$;
create function public.accounting_command(org_id uuid,action text,payload jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.command(org_id,action,payload)$$;
revoke all on all functions in schema private from public,anon,authenticated;
grant execute on function private.role_for(uuid),private.can_payroll(uuid),private.can_read_transaction(uuid,uuid),private.command(uuid,text,jsonb) to authenticated;
revoke all on function public.accounting_command(uuid,text,jsonb) from public,anon;
grant execute on function public.accounting_command(uuid,text,jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('receipts','receipts',false,3145728,array['application/pdf','image/jpeg','image/png']) on conflict(id) do nothing;
-- No overwrite/delete policy: originals remain available for audit. Random object names avoid collisions.
create policy receipt_read on storage.objects for select to authenticated using(bucket_id='receipts' and exists(select 1 from public.transactions t where split_part(name,'/',1)=t.org_id::text and split_part(name,'/',2)=t.id::text and private.can_read_transaction(t.org_id,t.id)));
create policy receipt_insert on storage.objects for insert to authenticated with check(bucket_id='receipts' and exists(select 1 from public.transactions t where split_part(name,'/',1)=t.org_id::text and split_part(name,'/',2)=t.id::text and private.can_read_transaction(t.org_id,t.id)));

-- One database statement gives dashboard/reports a consistent RLS-filtered snapshot.
create function public.business_snapshot(org_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'org',(select to_jsonb(o.*) from public.organizations o where id=org_id),
  'membership',(select to_jsonb(m.*) from public.memberships m where m.org_id=business_snapshot.org_id and user_id=auth.uid()),
  'accounts',coalesce((select jsonb_agg(a order by a.code) from public.accounts a where a.org_id=business_snapshot.org_id),'[]'),
  'contacts',coalesce((select jsonb_agg(a order by a.name) from public.contacts a where a.org_id=business_snapshot.org_id),'[]'),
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
