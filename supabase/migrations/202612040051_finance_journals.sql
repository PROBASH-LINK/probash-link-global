begin;
create table global_private.journal_mappings (
  id uuid primary key, org_id uuid not null, policy_id uuid not null, policy_version text not null,
  debit text not null check(debit ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'), credit text not null check(credit ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  evidence text not null check(length(evidence) between 4 and 140), maker uuid not null references auth.users,
  decision text check(decision in ('approved','declined')), reviewer uuid references auth.users, receipt text, decided_at timestamptz,
  foreign key(org_id,policy_id) references public.finance_policies(org_id,id), check(debit<>credit), check(maker<>reviewer)
);
create unique index journal_policy_mapping on global_private.journal_mappings(policy_id,policy_version) where decision is null or decision='approved';
create table global_private.posted_journals (
  entry_id uuid primary key, org_id uuid not null, mapping_id uuid not null references global_private.journal_mappings,
  debit text not null, credit text not null, amount numeric(16,2) not null check(amount>0 and amount::text<>'NaN'),
  currency text not null, book text not null, posted_at timestamptz not null, check(debit<>credit),
  foreign key(org_id,entry_id) references public.finance_entries(org_id,id)
);
alter table global_private.journal_mappings enable row level security;
alter table global_private.posted_journals enable row level security;
revoke all on global_private.journal_mappings,global_private.posted_journals from public,anon,authenticated;

create function public.global_journal_mapping_propose(target uuid,policy uuid,attempt uuid,debit_code text,credit_code text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare p public.finance_policies; prior global_private.journal_mappings;
begin
  if not global_private.allowed(target,'M20','finance.enter') then raise insufficient_privilege; end if;
  select * into p from public.finance_policies where id=policy and org_id=target and approved and (effective_until is null or effective_until>now()) for update;
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.journal_mappings where id=attempt;
  if found then
    if (prior.policy_id,prior.policy_version,prior.maker,prior.debit,prior.credit,prior.evidence) is not distinct from
       (policy,p.version,auth.uid(),trim(debit_code),trim(credit_code),trim(proof)) then return; end if;
    raise insufficient_privilege;
  end if;
  insert into global_private.journal_mappings(id,org_id,policy_id,policy_version,debit,credit,evidence,maker)
    values(attempt,target,policy,p.version,trim(debit_code),trim(credit_code),trim(proof),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.mapping_proposed',attempt);
end $$;
create function public.global_journal_mapping_decide(target uuid,item uuid,choice text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare m global_private.journal_mappings;
begin
  if not global_private.allowed(target,'M20','finance.approve') or choice is null or choice not in ('approved','declined')
     or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
  select * into m from global_private.journal_mappings where id=item and org_id=target for update;
  if not found or m.maker=auth.uid() then raise insufficient_privilege; end if;
  if m.decision is not null then
    if (m.decision,m.reviewer,m.receipt) is not distinct from (choice,auth.uid(),trim(proof)) then return; end if;
    raise insufficient_privilege;
  end if;
  if choice='approved' then
    perform 1 from public.finance_policies p where p.org_id=target and p.id=m.policy_id and p.approved and p.version=m.policy_version and (p.effective_until is null or p.effective_until>now()) for share;
    if not found then raise insufficient_privilege; end if;
    if not exists(select from public.memberships a join public.permission_grants g using(org_id,person_id) join auth.users u on u.id=a.person_id
      where a.org_id=target and a.person_id=m.maker and a.active and g.permission='finance.enter' and (g.expires_at is null or g.expires_at>now())
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
  end if;
  update global_private.journal_mappings set decision=choice,reviewer=auth.uid(),receipt=trim(proof),decided_at=now() where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.mapping_'||choice,item);
end $$;

create function global_private.record_posted_journal() returns trigger language plpgsql security definer set search_path='' as $$
declare m global_private.journal_mappings; original global_private.posted_journals;
begin
  if new.reversal_of is not null then
    select * into original from global_private.posted_journals where entry_id=new.reversal_of and org_id=new.org_id;
    if not found then return new; end if;
    if new.currency<>original.currency or new.amount<>-original.amount or new.book<>original.book then raise check_violation; end if;
    insert into global_private.posted_journals values(new.id,new.org_id,original.mapping_id,original.credit,original.debit,original.amount,original.currency,original.book,new.posted_at);
  else
    select * into m from global_private.journal_mappings where org_id=new.org_id and policy_id=new.policy_id and policy_version=new.policy_version and decision='approved' for share;
    if not found then return new; end if;
    insert into global_private.posted_journals values(new.id,new.org_id,m.id,m.debit,m.credit,new.amount,new.currency,new.book,new.posted_at);
  end if;
  return new;
end $$;
create trigger finance_entry_journal after update of posted_at on public.finance_entries for each row
  when (old.posted_at is null and new.posted_at is not null) execute function global_private.record_posted_journal();

create function public.global_journal_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_finance_access(target) then raise insufficient_privilege; end if;
  return jsonb_build_object('mappings',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'policy',m.policy_id,'label',p.label,'version',m.policy_version,
    'debit',m.debit,'credit',m.credit,'evidence',m.evidence,'state',coalesce(m.decision,'pending'),'mine',m.maker=auth.uid(),'receipt',m.receipt) order by p.label,m.id)
    from global_private.journal_mappings m join public.finance_policies p on p.id=m.policy_id where m.org_id=target),'[]'),
    'journals',coalesce((select jsonb_agg(jsonb_build_object('entry',j.entry_id,'reference',e.reference,'book',j.book,'currency',j.currency,'amount',j.amount::text,
    'debit',j.debit,'credit',j.credit,'at',j.posted_at,'reversal',e.reversal_of is not null) order by j.posted_at desc,j.entry_id)
    from global_private.posted_journals j join public.finance_entries e on e.id=j.entry_id where j.org_id=target),'[]'));
end $$;
revoke all on function global_private.record_posted_journal(),public.global_journal_mapping_propose(uuid,uuid,uuid,text,text,text),public.global_journal_mapping_decide(uuid,uuid,text,text),public.global_journal_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_journal_mapping_propose(uuid,uuid,uuid,text,text,text),public.global_journal_mapping_decide(uuid,uuid,text,text),public.global_journal_desk(uuid) to authenticated;
commit;
