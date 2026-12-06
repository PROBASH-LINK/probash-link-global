begin;
create table global_private.subscription_discounts (
  request_id uuid primary key references global_private.subscription_requests, maker uuid not null references auth.users,
  gross numeric(14,2) not null, deduction numeric(14,2) not null check(deduction>0 and deduction<gross and gross::text<>'NaN'),
  currency text not null, valid_from timestamptz not null, valid_until timestamptz not null check(isfinite(valid_until) and valid_until>valid_from),
  authority text not null check(length(authority) between 4 and 160), deadline timestamptz not null,
  reviewer uuid references auth.users check(reviewer<>maker), decision text check(decision in ('approved','declined')), review_ref text,
  customer_decision text check(customer_decision in ('accepted','declined')), customer_ref text
);
alter table global_private.subscription_discounts enable row level security;
revoke all on global_private.subscription_discounts from public,anon,authenticated;

create function public.global_subscription_discount(item uuid,reduction numeric,start_at timestamptz,end_at timestamptz,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.subscription_requests; o global_private.subscription_offers; d global_private.subscription_discounts;
begin
  if not global_private.executive() then raise insufficient_privilege; end if;
  select * into r from global_private.subscription_requests where id=item and requester<>auth.uid() and not trial for update;
  if not found or not exists(select from public.organizations where id=r.org_id and active) then raise insufficient_privilege; end if;
  select * into d from global_private.subscription_discounts where request_id=item;
  if found then
    if (d.maker,d.deduction,d.valid_from,d.valid_until,d.authority) is not distinct from (auth.uid(),reduction,start_at,end_at,trim(proof)) then return; end if;
    raise insufficient_privilege;
  end if;
  if r.state<>'requested' or not isfinite(start_at) or end_at<=now() or reduction<>round(reduction,2) then raise check_violation; end if;
  select * into strict o from global_private.subscription_offers where id=r.offer;
  insert into global_private.subscription_discounts(request_id,maker,gross,deduction,currency,valid_from,valid_until,authority,deadline)
    values(item,auth.uid(),o.amount,reduction,o.currency,start_at,end_at,trim(proof),least(now()+interval '7 days',end_at));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),r.org_id,'subscription.discount_proposed',item);
end $$;
create function public.global_subscription_discount_decide(item uuid,operation text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.subscription_requests; d global_private.subscription_discounts; k text;
begin
  if not global_private.verified() or operation is null or operation not in ('approve','reject','accept','decline') or proof is null
    or length(trim(proof)) not between 4 and 160 then raise insufficient_privilege; end if;
  select * into r from global_private.subscription_requests where id=item for update;
  select * into d from global_private.subscription_discounts where request_id=item for update;
  if not found or r.state<>'requested' or not exists(select from public.organizations where id=r.org_id and active) then raise insufficient_privilege; end if;
  if operation in ('approve','reject') then
    if not global_private.executive() or auth.uid() in (d.maker,r.requester) then raise insufficient_privilege; end if;
    k:=case when operation='approve' then 'approved' else 'declined' end;
    if d.decision=k and d.reviewer=auth.uid() and d.review_ref=trim(proof) then return; end if;
    if d.decision is not null or (k='approved' and (clock_timestamp()>=d.deadline or not exists(select from public.executive_assignments e
      join auth.users u on u.id=e.person_id where e.person_id=d.maker and e.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())))) then raise insufficient_privilege; end if;
    update global_private.subscription_discounts set decision=k,reviewer=auth.uid(),review_ref=trim(proof) where request_id=item;
  else
    if auth.uid()<>r.requester or not global_private.subscription_requester(r.org_id) or d.decision is distinct from 'approved' then raise insufficient_privilege; end if;
    k:=case when operation='accept' then 'accepted' else 'declined' end;
    if d.customer_decision=k and d.customer_ref=trim(proof) then return; end if;
    if d.customer_decision is not null or (k='accepted' and not (clock_timestamp()>=d.valid_from and clock_timestamp()<d.valid_until)) then raise insufficient_privilege; end if;
    update global_private.subscription_discounts set customer_decision=k,customer_ref=trim(proof) where request_id=item;
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),r.org_id,'subscription.discount_'||operation,item);
end $$;
create function global_private.check_contract_discount() returns trigger language plpgsql security definer set search_path='' as $$
declare d global_private.subscription_discounts; projected_start timestamptz; term interval;
begin
  select * into d from global_private.subscription_discounts where request_id=new.id;
  if not found or d.decision='declined' or d.customer_decision='declined' then return new; end if;
  if d.customer_decision is distinct from 'accepted' or d.decision is distinct from 'approved' or now()<d.valid_from or now()>=d.valid_until
    or (new.state='active' and (new.start_at<d.valid_from or new.end_at>d.valid_until)) then raise check_violation; end if;
  if new.state in ('funded','proposed') then
    select greatest(now(),max(end_at)) into projected_start from global_private.subscription_requests
      where org_id=new.org_id and plan=new.plan and state='active';
    select case period when 'monthly' then interval '1 month' when 'annual' then interval '1 year' end into strict term
      from global_private.subscription_offers where id=new.offer;
    if term is null or projected_start+term>d.valid_until then raise check_violation; end if;
  end if;
  return new;
end $$;
create trigger contract_discount_terms before update of state on global_private.subscription_requests for each row
  when (new.state in ('funded','proposed','active') and new.state<>old.state) execute function global_private.check_contract_discount();

revoke all on function global_private.check_contract_discount(),public.global_subscription_discount(uuid,numeric,timestamptz,timestamptz,text),public.global_subscription_discount_decide(uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_subscription_discount(uuid,numeric,timestamptz,timestamptz,text),public.global_subscription_discount_decide(uuid,text,text) to authenticated;
create or replace function public.global_subscription_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare executive boolean:=coalesce(global_private.executive(),false);
begin
  if not public.global_subscription_access(target) or (target is null and not executive) then raise insufficient_privilege; end if;
  return jsonb_build_object('executive',executive,'request',global_private.subscription_requester(target),'offers',public.global_subscription_catalog(),
    'drafts',case when executive then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'plan',plan,'version',version,'period',period,
      'days',trial_days,'amount',amount::text,'currency',currency,'modules',modules,'proof',policy_ref,'publish',maker<>auth.uid())),'[]') from global_private.subscription_offers where published_at is null) else '[]'::jsonb end,
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'organization',g.display_name,'offer',o.label,'version',o.version,'period',o.period,'currency',o.currency,'amount',(case when dc.customer_decision='accepted' then dc.gross-dc.deduction else o.amount end)::text,'modules',o.modules,
      'discount',case when dc.request_id is not null then jsonb_build_object('gross',dc.gross::text,'deduction',dc.deduction::text,'net',(dc.gross-dc.deduction)::text,'currency',dc.currency,'from',dc.valid_from,'until',dc.valid_until,'authority',dc.authority,'decision',dc.decision,'customer',dc.customer_decision,
        'review',executive and auth.uid() not in(r.requester,dc.maker) and dc.decision is null and r.state='requested',
        'consent',r.requester=auth.uid() and dc.decision='approved' and dc.customer_decision is null and r.state='requested') end,
      'canDiscount',executive and r.requester<>auth.uid() and not r.trial and r.state='requested' and dc.request_id is null,
      'state',case when r.state='active' and r.end_at<=now() then 'expired' when r.state='active' and r.start_at>now() then 'scheduled' else r.state end,
      'agreement',r.agreement_ref,'financeRef',r.finance_ref,'proposalRef',r.proposal_ref,'decisionRef',r.decision_ref,'start',r.start_at,'end',r.end_at,
      'finance',(dc.request_id is null or dc.decision='declined' or dc.customer_decision in ('accepted','declined')) and not r.trial and r.state='requested' and r.requester<>auth.uid() and global_private.allowed(r.org_id,'M20','finance.reconcile'),
      'propose',executive and auth.uid() is distinct from r.finance_actor and ((r.state='requested' and r.trial) or r.state='funded' or (r.state='proposed' and now()>=r.proposed_at+interval '1 day')),
      'activate',executive and r.state='proposed' and r.proposer<>auth.uid() and auth.uid() is distinct from r.finance_actor and now()<r.proposed_at+interval '1 day',
      'decline',executive and r.requester<>auth.uid() and r.proposer is distinct from auth.uid() and r.state in ('requested','funded','proposed'))
      order by g.display_name,o.plan,r.id),'[]') from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
      left join global_private.subscription_discounts dc on dc.request_id=r.id join public.organizations g on g.id=r.org_id where (target=r.org_id or (executive and target is null)) and (executive or r.requester=auth.uid() or global_private.allowed(r.org_id,'M20','finance.reconcile'))));
end $$;
create or replace function public.global_retained_records(target uuid,category text,first_row integer,item uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare access jsonb:=public.global_retained_access(target);
begin
  if category is null or category not in ('contracts','journals') or (access->>category)::boolean is not true then raise insufficient_privilege; end if;
  if first_row is null or first_row<0 then raise check_violation; end if;
  if category='contracts' then
    return coalesce((select jsonb_agg(to_jsonb(record) order by record.start_at desc,record.id) from (
      select r.id,r.start_at,r.end_at,o.label,o.version,o.period,o.currency,(case when dc.customer_decision='accepted' then dc.gross-dc.deduction else o.amount end)::text as amount,
        o.amount::text as gross_amount,case when dc.customer_decision='accepted' then dc.deduction::text else '0.00' end as discount_amount,o.modules,r.agreement_ref,r.decision_ref,
        case when r.end_at<=now() then 'expired' when r.start_at>now() then 'scheduled' else 'active' end as state
      from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
      left join global_private.subscription_discounts dc on dc.request_id=r.id
      where r.org_id=target and r.state='active' and (item is null or r.id=item) order by r.start_at desc,r.id limit 26 offset first_row
    ) record),'[]');
  end if;
  return coalesce((select jsonb_agg(to_jsonb(record) order by record.posted_at desc,record.id) from (
    select j.entry_id as id,j.posted_at,j.book,j.currency,j.amount::text,j.debit,j.credit,e.reference,e.policy_version,e.reconciled_at,
      (e.reversal_of is not null) as reversal
    from global_private.posted_journals j join public.finance_entries e on (e.org_id,e.id)=(j.org_id,j.entry_id)
    where j.org_id=target and (item is null or j.entry_id=item) order by j.posted_at desc,j.entry_id limit 26 offset first_row
  ) record),'[]');
end $$;
commit;
