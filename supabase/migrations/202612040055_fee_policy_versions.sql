begin;
create table global_private.fee_policy_proposals (
  id uuid primary key, org_id uuid not null references public.organizations, book text not null check(book in ('partner','recruitment','subscription')),
  label text not null check(length(label) between 2 and 100), version text not null check(length(version) between 1 and 60),
  currency text not null check(currency ~ '^[A-Z]{3}$'), amount numeric(16,2) not null check(amount>0 and amount::text<>'NaN'),
  starts timestamptz not null, ends timestamptz not null check(ends>starts and isfinite(ends)), predecessor uuid references public.finance_policies,
  evidence text not null check(length(evidence) between 4 and 160), maker uuid not null references auth.users, created_at timestamptz not null default now(),
  deadline timestamptz not null, reviewer uuid references auth.users check(reviewer<>maker), decision text check(decision in ('approved','declined')),
  receipt text, decided_at timestamptz, result uuid unique references public.finance_policies
);
alter table global_private.fee_policy_proposals enable row level security;
revoke all on global_private.fee_policy_proposals from public,anon,authenticated;

create function public.global_fee_policy_propose(target uuid,attempt uuid,book_name text,policy_label text,revision text,money text,price numeric,
  start_at timestamptz,end_at timestamptz,prior uuid,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare previous global_private.fee_policy_proposals;
begin
  if not global_private.executive() or not exists(select from public.organizations where id=target and active) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,55));
  select * into previous from global_private.fee_policy_proposals where id=attempt;
  if found then
    if (previous.org_id,previous.book,previous.label,previous.version,previous.currency,previous.amount,previous.starts,previous.ends,previous.predecessor,previous.evidence,previous.maker)
      is not distinct from (target,book_name,trim(policy_label),trim(revision),money,price,start_at,end_at,prior,trim(proof),auth.uid()) then return; end if;
    raise insufficient_privilege;
  end if;
  if not isfinite(start_at) or start_at<=clock_timestamp() or price<>round(price,2) then raise check_violation; end if;
  if prior is not null and not exists(select from public.finance_policies where id=prior and org_id=target and book=book_name
    and lower(trim(label))=lower(trim(policy_label)) and currency=money and approved and effective_until is null and effective_from<start_at)
    then raise check_violation; end if;
  insert into global_private.fee_policy_proposals(id,org_id,book,label,version,currency,amount,starts,ends,predecessor,evidence,maker,deadline)
    values(attempt,target,book_name,trim(policy_label),trim(revision),money,price,start_at,end_at,prior,trim(proof),auth.uid(),least(start_at,now()+interval '7 days'));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.policy_proposed',attempt);
end $$;

create function public.global_fee_policy_decide(target uuid,item uuid,choice text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare draft global_private.fee_policy_proposals; result_id uuid;
begin
  if not global_private.executive() or choice is null or choice not in ('approved','declined') or proof is null
    or length(trim(proof)) not between 4 and 160 then raise insufficient_privilege; end if;
  select * into draft from global_private.fee_policy_proposals where id=item and org_id=target and maker<>auth.uid() for update;
  if not found then raise insufficient_privilege; end if;
  if draft.decision is not null then
    if (draft.reviewer,draft.decision,draft.receipt) is not distinct from (auth.uid(),choice,trim(proof)) then return; end if;
    raise insufficient_privilege;
  end if;
  if not exists(select from public.organizations where id=target and active) or draft.deadline<=clock_timestamp() or not exists(
    select from public.executive_assignments e join auth.users u on u.id=e.person_id where e.person_id=draft.maker and e.active
    and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
  if choice='approved' then
    perform pg_advisory_xact_lock(hashtextextended(target::text||draft.book||lower(draft.label)||draft.currency,55));
    if draft.predecessor is not null then
      update public.finance_policies set effective_until=draft.starts where id=draft.predecessor and org_id=target and approved
        and book=draft.book and currency=draft.currency and lower(trim(label))=lower(draft.label)
        and effective_until is null and effective_from<draft.starts;
      if not found then raise check_violation; end if;
    end if;
    if exists(select from public.finance_policies p where p.org_id=target and p.book=draft.book and p.currency=draft.currency and p.approved
      and lower(trim(p.label))=lower(draft.label) and (lower(trim(p.version))=lower(draft.version)
       or tstzrange(p.effective_from,p.effective_until,'[)') && tstzrange(draft.starts,draft.ends,'[)'))) then raise check_violation; end if;
    insert into public.finance_policies(org_id,book,label,version,currency,amount,effective_from,effective_until,approved)
      values(target,draft.book,draft.label,draft.version,draft.currency,draft.amount,draft.starts,draft.ends,true) returning id into result_id;
  end if;
  update global_private.fee_policy_proposals set reviewer=auth.uid(),decision=choice,receipt=trim(proof),decided_at=now(),result=result_id where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.policy_'||choice,item);
end $$;

create function public.global_fee_policy_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.executive() or not exists(select from public.organizations where id=target and active) then raise insufficient_privilege; end if;
  return jsonb_build_object('policies',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'book',p.book,'label',p.label,'version',p.version,
    'currency',p.currency,'amount',p.amount::text,'start',p.effective_from,'end',p.effective_until) order by p.label,p.effective_from desc)
    from public.finance_policies p where p.org_id=target and p.approved),'[]'),
    'proposals',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'book',d.book,'label',d.label,'version',d.version,'currency',d.currency,
      'amount',d.amount::text,'start',d.starts,'end',d.ends,'previous',d.predecessor,'proof',d.evidence,'receipt',d.receipt,'deadline',d.deadline,
      'state',coalesce(d.decision,case when d.deadline<=now() then 'expired' else 'pending' end),'review',d.maker<>auth.uid() and d.decision is null and d.deadline>now())
      order by d.created_at desc,d.id) from global_private.fee_policy_proposals d where d.org_id=target),'[]'));
end $$;
revoke all on function public.global_fee_policy_propose(uuid,uuid,text,text,text,text,numeric,timestamptz,timestamptz,uuid,text),public.global_fee_policy_decide(uuid,uuid,text,text),public.global_fee_policy_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_fee_policy_propose(uuid,uuid,text,text,text,text,numeric,timestamptz,timestamptz,uuid,text),public.global_fee_policy_decide(uuid,uuid,text,text),public.global_fee_policy_desk(uuid) to authenticated;
commit;
