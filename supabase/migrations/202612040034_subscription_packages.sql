begin;
create function global_private.valid_package_modules(v text[]) returns boolean language sql immutable set search_path='' as $$
  select coalesce(cardinality(v) between 1 and 28 and cardinality(v)=(select count(distinct m) from unnest(v) m)
    and not exists(select 1 from unnest(v) m where m is null or m !~ '^M(0[1-9]|1[0-9]|2[0-8])$'),false)
$$;
create table global_private.subscription_offers (
  id uuid primary key default gen_random_uuid(), plan text not null check(plan ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  version text not null check(length(trim(version)) between 1 and 60), label text not null check(length(trim(label)) between 3 and 120),
  period text not null check(period in ('trial','monthly','annual')), trial_days integer,
  amount numeric(14,2) not null check(amount>=0), currency text not null check(currency ~ '^[A-Z]{3}$'),
  modules text[] not null check(global_private.valid_package_modules(modules)), policy_ref text not null check(length(trim(policy_ref)) between 4 and 160),
  maker uuid not null references auth.users, publisher uuid references auth.users, published_at timestamptz, ended_at timestamptz,
  unique(plan,version,period),check(publisher<>maker),check((publisher is null)=(published_at is null)),
  check((period='trial' and trial_days is not null and trial_days>0 and amount=0) or (period<>'trial' and trial_days is null))
);
create unique index subscription_current_version on global_private.subscription_offers(plan,period) where published_at is not null and ended_at is null;
create table global_private.subscription_requests (
  id uuid primary key, org_id uuid not null references public.organizations, offer uuid not null references global_private.subscription_offers,
  plan text not null, trial boolean not null, requester uuid not null references auth.users, agreement_ref text not null,
  state text not null default 'requested' check(state in ('requested','funded','proposed','active','declined')),
  finance_actor uuid references auth.users, finance_ref text, proposer uuid references auth.users, proposed_at timestamptz, proposal_ref text,
  reviewer uuid references auth.users, decision_ref text, start_at timestamptz,end_at timestamptz,
  check(proposer<>reviewer),check(finance_actor<>requester),check(end_at>start_at)
);
create unique index subscription_pending on global_private.subscription_requests(org_id,plan) where state in ('requested','funded','proposed');
create unique index subscription_trial_once on global_private.subscription_requests(org_id,plan) where trial and state='active';
alter table global_private.subscription_offers enable row level security;
alter table global_private.subscription_requests enable row level security;
revoke all on global_private.subscription_offers,global_private.subscription_requests from public,anon,authenticated;

create function public.global_subscription_catalog() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'plan',plan,'version',version,'period',period,'days',trial_days,
    'amount',amount::text,'currency',currency,'modules',modules) order by label,period,version),'[]'::jsonb)
    from global_private.subscription_offers where published_at is not null and ended_at is null
$$;
create function global_private.subscription_requester(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select global_private.verified() and exists(select 1 from public.memberships m join public.organizations o on o.id=m.org_id and o.active
    join public.permission_grants g on (g.org_id,g.person_id)=(m.org_id,m.person_id) and g.permission='subscription.request'
    where m.org_id=target and m.person_id=auth.uid() and m.active and (g.expires_at is null or now()<g.expires_at))
$$;
create function public.global_subscription_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(global_private.executive(),false) or global_private.subscription_requester(target) or global_private.allowed(target,'M20','finance.reconcile')
$$;
create function public.global_subscription_offer(code text,revision text,title text,term text,days integer,price numeric,money text,package text[],proof text)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  if price is null or price<0 or price<>round(price,2) or price::text in ('NaN','Infinity') then raise exception 'Invalid amount' using errcode='22023'; end if;
  insert into global_private.subscription_offers(plan,version,label,period,trial_days,amount,currency,modules,policy_ref,maker)
  values(upper(trim(code)),trim(revision),trim(title),term,days,price,upper(trim(money)),package,trim(proof),auth.uid()) returning id into saved;
  insert into public.activity_log(actor,event,resource) values(auth.uid(),'subscription.offer_drafted',saved);
  return saved;
end $$;
create function public.global_subscription_publish(item uuid) returns void language plpgsql security definer set search_path='' as $$
declare draft global_private.subscription_offers;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  select * into draft from global_private.subscription_offers where id=item and published_at is null and maker<>auth.uid();
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(draft.plan||draft.period,34));
  update global_private.subscription_offers set ended_at=now() where plan=draft.plan and period=draft.period and published_at is not null and ended_at is null;
  update global_private.subscription_offers o set publisher=auth.uid(),published_at=now() where id=item and maker<>auth.uid() and published_at is null
    and exists(select 1 from public.executive_assignments e join auth.users u on u.id=e.person_id where e.person_id=o.maker and e.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()));
  if not found then raise insufficient_privilege; end if;
  insert into public.activity_log(actor,event,resource) values(auth.uid(),'subscription.offer_published',item);
end $$;
create function public.global_subscription_request(target uuid,chosen uuid,attempt uuid,proof text) returns void language plpgsql security definer set search_path='' as $$
declare o global_private.subscription_offers; prior global_private.subscription_requests;
begin
  if not global_private.subscription_requester(target) or proof is null or length(trim(proof)) not between 4 and 160 then raise insufficient_privilege; end if;
  select * into o from global_private.subscription_offers where id=chosen and published_at is not null and ended_at is null for share;
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||o.plan,34));
  select * into prior from global_private.subscription_requests where id=attempt;
  if found then
    if (prior.org_id,prior.offer,prior.requester,prior.agreement_ref) is distinct from (target,chosen,auth.uid(),trim(proof)) then raise insufficient_privilege; end if;
    return;
  end if;
  if o.period='trial' and exists(select 1 from global_private.subscription_requests where org_id=target and plan=o.plan and state='active' and trial) then raise exception 'Trial already used' using errcode='23505'; end if;
  insert into global_private.subscription_requests(id,org_id,offer,plan,trial,requester,agreement_ref) values(attempt,target,chosen,o.plan,o.period='trial',auth.uid(),trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'subscription.requested',attempt);
end $$;
create function public.global_subscription_decide(item uuid,operation text,proof text) returns void language plpgsql security definer set search_path='' as $$
declare r global_private.subscription_requests; o global_private.subscription_offers; start_date timestamptz; end_date timestamptz; m text; old public.entitlements;
begin
  select * into r from global_private.subscription_requests where id=item for update;
  if not found or proof is null or length(trim(proof)) not between 4 and 160 then raise insufficient_privilege; end if;
  select * into o from global_private.subscription_offers where id=r.offer and published_at is not null for share;
  if not found or not exists(select 1 from public.organizations where id=r.org_id and active) then raise insufficient_privilege; end if;
  if operation='finance' and not r.trial and r.state='requested' and r.requester<>auth.uid() and global_private.allowed(r.org_id,'M20','finance.reconcile') then
    update global_private.subscription_requests set state='funded',finance_actor=auth.uid(),finance_ref=trim(proof) where id=item;
  elsif not coalesce(global_private.executive(),false) then raise insufficient_privilege;
  elsif operation='decline' and r.state in ('requested','funded','proposed') and r.requester<>auth.uid() then
    update global_private.subscription_requests set state='declined',decision_ref=trim(proof),reviewer=auth.uid() where id=item and proposer is distinct from auth.uid();
    if not found then raise insufficient_privilege; end if;
  elsif operation='propose' and ((r.state='requested' and r.trial) or r.state='funded' or (r.state='proposed' and now()>=r.proposed_at+interval '1 day'))
    and auth.uid() is distinct from r.finance_actor then
    update global_private.subscription_requests set state='proposed',proposer=auth.uid(),proposed_at=now(),proposal_ref=trim(proof) where id=item;
  elsif operation='activate' and r.state='proposed' and r.proposer<>auth.uid() and auth.uid() is distinct from r.finance_actor and now()<r.proposed_at+interval '1 day' then
    if not exists(select 1 from public.executive_assignments e join auth.users u on u.id=e.person_id where e.active and e.person_id=r.proposer
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
    perform pg_advisory_xact_lock(hashtextextended(r.org_id::text||r.plan,34));
    select greatest(now(),max(end_at)) into start_date from global_private.subscription_requests where org_id=r.org_id and plan=r.plan and state='active';
    end_date:=start_date+case o.period when 'trial' then make_interval(days=>o.trial_days) when 'monthly' then interval '1 month' else interval '1 year' end;
    for m in select unnest(o.modules) order by 1 loop
      select * into old from public.entitlements where org_id=r.org_id and module=m for update;
      if found and (old.starts_at>end_date or (old.ends_at<start_date and old.ends_at>now()))
        then raise exception 'Separate entitlement period requires review' using errcode='40001'; end if;
      insert into public.entitlements(org_id,module,starts_at,ends_at) values(r.org_id,m,start_date,end_date)
      on conflict(org_id,module) do update set starts_at=case when entitlements.ends_at<=now() then excluded.starts_at else least(entitlements.starts_at,excluded.starts_at) end,
        ends_at=case when entitlements.ends_at is null then null else greatest(entitlements.ends_at,excluded.ends_at) end
      where entitlements.starts_at<=excluded.ends_at and (entitlements.ends_at is null or entitlements.ends_at<=now() or entitlements.ends_at>=excluded.starts_at);
      if not found then raise exception 'Entitlement period changed' using errcode='40001'; end if;
    end loop;
    update global_private.subscription_requests set state='active',reviewer=auth.uid(),decision_ref=trim(proof),start_at=start_date,end_at=end_date where id=item;
  else raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),r.org_id,'subscription.'||operation,item);
end $$;
create function public.global_subscription_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare executive boolean:=coalesce(global_private.executive(),false);
begin
  if not public.global_subscription_access(target) or (target is null and not executive) then raise insufficient_privilege; end if;
  return jsonb_build_object('executive',executive,'request',global_private.subscription_requester(target),'offers',public.global_subscription_catalog(),
    'drafts',case when executive then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'plan',plan,'version',version,'period',period,
      'days',trial_days,'amount',amount::text,'currency',currency,'modules',modules,'proof',policy_ref,'publish',maker<>auth.uid())),'[]') from global_private.subscription_offers where published_at is null) else '[]'::jsonb end,
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'organization',g.display_name,'offer',o.label,'version',o.version,'period',o.period,'currency',o.currency,'amount',o.amount::text,'modules',o.modules,
      'state',case when r.state='active' and r.end_at<=now() then 'expired' when r.state='active' and r.start_at>now() then 'scheduled' else r.state end,
      'agreement',r.agreement_ref,'financeRef',r.finance_ref,'proposalRef',r.proposal_ref,'decisionRef',r.decision_ref,'start',r.start_at,'end',r.end_at,
      'finance',not r.trial and r.state='requested' and r.requester<>auth.uid() and global_private.allowed(r.org_id,'M20','finance.reconcile'),
      'propose',executive and auth.uid() is distinct from r.finance_actor and ((r.state='requested' and r.trial) or r.state='funded' or (r.state='proposed' and now()>=r.proposed_at+interval '1 day')),
      'activate',executive and r.state='proposed' and r.proposer<>auth.uid() and auth.uid() is distinct from r.finance_actor and now()<r.proposed_at+interval '1 day',
      'decline',executive and r.requester<>auth.uid() and r.proposer is distinct from auth.uid() and r.state in ('requested','funded','proposed'))
      order by g.display_name,o.plan,r.id),'[]') from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
      join public.organizations g on g.id=r.org_id where (target=r.org_id or (executive and target is null)) and (executive or r.requester=auth.uid() or global_private.allowed(r.org_id,'M20','finance.reconcile'))));
end $$;
revoke all on function global_private.valid_package_modules(text[]),global_private.subscription_requester(uuid),public.global_subscription_access(uuid),
 public.global_subscription_catalog(),public.global_subscription_offer(text,text,text,text,integer,numeric,text,text[],text),public.global_subscription_publish(uuid),
 public.global_subscription_request(uuid,uuid,uuid,text),public.global_subscription_decide(uuid,text,text),public.global_subscription_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_subscription_catalog() to anon,authenticated;
grant execute on function public.global_subscription_access(uuid),public.global_subscription_offer(text,text,text,text,integer,numeric,text,text[],text),public.global_subscription_publish(uuid),
 public.global_subscription_request(uuid,uuid,uuid,text),public.global_subscription_decide(uuid,text,text),public.global_subscription_desk(uuid) to authenticated;
commit;
