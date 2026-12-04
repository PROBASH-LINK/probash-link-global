begin;
create table public.finance_policies (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 book text not null check(book in ('recruitment','subscription','partner')), label text not null, version text not null,
 currency text not null check(currency ~ '^[A-Z]{3}$'), amount numeric(16,2) not null check(amount>0),
 effective_from timestamptz not null, effective_until timestamptz, approved boolean not null default false,
 unique(org_id,book,label,version),unique(org_id,id),
 check(effective_until is null or effective_until>effective_from)
);
create table public.finance_entries (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 policy_id uuid not null, policy_version text not null, book text not null, currency text not null,
 amount numeric(16,2) not null check(amount<>0), reference text not null check(length(reference) between 4 and 140),
 retry_key uuid not null, reversal_of uuid unique, maker uuid not null references auth.users,
 checker uuid references auth.users, reconciler uuid references auth.users,
 entered_at timestamptz not null default now(), posted_at timestamptz, reconciled_at timestamptz,
 unique(org_id,id),unique(org_id,retry_key),foreign key(org_id,policy_id) references public.finance_policies(org_id,id),
 foreign key(org_id,reversal_of) references public.finance_entries(org_id,id),
 check((checker is null)=(posted_at is null)),check((reconciler is null)=(reconciled_at is null)),
 check(checker<>maker and reconciler<>maker and reconciler<>checker),check(reconciler is null or posted_at is not null)
);
alter table public.finance_policies enable row level security;
alter table public.finance_entries enable row level security;
revoke all on public.finance_policies,public.finance_entries from public,anon,authenticated;
create function public.global_finance_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select global_private.allowed(target,'M20','finance.enter') or global_private.allowed(target,'M20','finance.approve') or global_private.allowed(target,'M20','finance.reconcile') $$;
create function public.global_finance_enter(target uuid, policy uuid, reversal uuid, receipt_ref text, attempt uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.finance_policies; original public.finance_entries; prior public.finance_entries; saved uuid;
begin
 if not global_private.allowed(target,'M20','finance.enter') then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||attempt::text,20));
 select * into prior from public.finance_entries where org_id=target and retry_key=attempt;
 if prior.id is not null then
 if prior.maker<>auth.uid() or prior.reference<>trim(receipt_ref) or prior.reversal_of is distinct from reversal or (reversal is null and prior.policy_id is distinct from policy) then raise exception 'Retry conflict'; end if;
 return prior.id; end if;
 if (policy is null)=(reversal is null) then raise exception 'Select exactly one policy or posted entry'; end if;
 if reversal is not null then
 select * into strict original from public.finance_entries where org_id=target and id=reversal and posted_at is not null and reversal_of is null for share;
 insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,reversal_of,maker)
 values(target,original.policy_id,original.policy_version,original.book,original.currency,-original.amount,trim(receipt_ref),attempt,reversal,auth.uid()) returning id into saved;
 else
 select * into strict p from public.finance_policies where id=policy and org_id=target and approved and effective_from<=now() and (effective_until is null or effective_until>now()) for share;
 insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
 values(target,p.id,p.version,p.book,p.currency,p.amount,trim(receipt_ref),attempt,auth.uid()) returning id into saved;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.entered',saved);return saved;
end $$;
create function public.global_finance_confirm(target uuid, item uuid, operation text) returns void language plpgsql security definer set search_path='' as $$
begin
 if operation='post' and global_private.allowed(target,'M20','finance.approve') then
 update public.finance_entries e set checker=auth.uid(),posted_at=now() where e.id=item and e.org_id=target and e.maker<>auth.uid() and e.checker is null
 and (e.reversal_of is not null or exists(select 1 from public.finance_policies p where p.id=e.policy_id and p.approved and p.version=e.policy_version and p.currency=e.currency and p.book=e.book and p.amount=e.amount and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())));
 elsif operation='reconcile' and global_private.allowed(target,'M20','finance.reconcile') then
 update public.finance_entries set reconciler=auth.uid(),reconciled_at=now() where id=item and org_id=target and checker is not null and reconciler is null and auth.uid() not in (maker,checker);
 else raise insufficient_privilege; end if;
 if not found then raise insufficient_privilege; end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.'||operation,item);
end $$;
create function public.global_finance_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.global_finance_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('entry',global_private.allowed(target,'M20','finance.enter'),'approve',global_private.allowed(target,'M20','finance.approve'),'reconcile',global_private.allowed(target,'M20','finance.reconcile'),
 'policies',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'version',p.version,'currency',p.currency,'amount',p.amount::text) order by p.label) from public.finance_policies p where p.org_id=target and p.approved and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())),'[]'::jsonb),
 'entries',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'reference',e.reference,'book',e.book,'currency',e.currency,'amount',e.amount::text,'version',e.policy_version,'posted',e.posted_at is not null,'reconciled',e.reconciled_at is not null,'canPost',e.maker<>auth.uid() and e.posted_at is null,'canReconcile',e.checker is not null and e.reconciler is null and auth.uid() not in(e.maker,e.checker),'canReverse',e.posted_at is not null and e.reversal_of is null and not exists(select 1 from public.finance_entries r where r.reversal_of=e.id)) order by e.entered_at desc) from public.finance_entries e where e.org_id=target),'[]'::jsonb));
end $$;
revoke all on function public.global_finance_access(uuid),public.global_finance_enter(uuid,uuid,uuid,text,uuid),public.global_finance_confirm(uuid,uuid,text),public.global_finance_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_finance_access(uuid),public.global_finance_enter(uuid,uuid,uuid,text,uuid),public.global_finance_confirm(uuid,uuid,text),public.global_finance_desk(uuid) to authenticated;
commit;