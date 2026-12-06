begin;
create table global_private.order_disputes (
  id uuid primary key, order_id uuid not null references public.service_orders, customer uuid not null references auth.users,
  reason text not null check(length(reason) between 10 and 1200), customer_ref text not null check(length(customer_ref) between 4 and 180),
  prior_state text not null check(prior_state in ('accepted','delivered')), accepted_scope text not null, amount numeric(16,2) not null,
  currency text not null, delivery_ref text, opened_at timestamptz not null default clock_timestamp(),
  provider uuid references auth.users, response text check(length(response) between 4 and 400), responded_at timestamptz,
  reviewer uuid references auth.users, decision text check(decision in ('resume','redeliver')),
  decision_ref text check(length(decision_ref) between 10 and 400), decided_at timestamptz,
  check(reviewer<>customer and reviewer<>provider), check(provider<>customer)
);
create unique index order_open_dispute on global_private.order_disputes(order_id) where decision is null;
alter table global_private.order_disputes enable row level security;
revoke all on global_private.order_disputes from public,anon,authenticated;

create function public.global_order_dispute_file(item uuid,attempt uuid,reason text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; d global_private.order_disputes; previous text;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id
    where s.id=item and r.requester_id=auth.uid() for update of s;
  if not found then raise insufficient_privilege; end if;
  select * into d from global_private.order_disputes where id=attempt;
  if found then
    if (d.order_id,d.customer,d.reason,d.customer_ref) is distinct from (item,auth.uid(),trim(reason),trim(proof)) then raise unique_violation; end if;
    return;
  end if;
  if o.status not in('accepted','delivered','disputed') then raise insufficient_privilege; end if;
  previous:=case when o.status='disputed' then case when o.delivery_ref is null then 'accepted' else 'delivered' end else o.status end;
  if o.status<>'disputed' then perform public.global_order_step(item,'disputed',null); end if;
  insert into global_private.order_disputes(id,order_id,customer,reason,customer_ref,prior_state,accepted_scope,amount,currency,delivery_ref)
    values(attempt,item,auth.uid(),trim(reason),trim(proof),previous,o.scope_of_work,o.amount,o.currency,o.delivery_ref);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.dispute_filed',attempt);
end $$;

create function public.global_order_dispute_decide(item uuid,operation text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare d global_private.order_disputes; o public.service_orders; domain text; next_state text;
begin
  if not global_private.verified() or operation is null or operation not in('respond','resume','redeliver') or nullif(trim(proof),'') is null
    then raise insufficient_privilege; end if;
  select s.* into o from public.service_orders s join global_private.order_disputes x on x.order_id=s.id where x.id=item for update of s;
  if not found then raise insufficient_privilege; end if;
  select * into strict d from global_private.order_disputes where id=item for update;
  if auth.uid()=d.customer then raise insufficient_privilege; end if;
  if operation='respond' then
    select global_private.offer_domain(category) into strict domain from public.service_offers where id=o.offer_id;
    if not global_private.allowed(o.org_id,domain,'order.fulfil') then raise insufficient_privilege; end if;
    if d.provider=auth.uid() and d.response=trim(proof) then return; end if;
    if d.provider is not null or d.decision is not null or o.status<>'disputed' then raise insufficient_privilege; end if;
    update global_private.order_disputes set provider=auth.uid(),response=trim(proof),responded_at=clock_timestamp() where id=item;
  else
    if not coalesce(global_private.executive(),false) or exists(select from public.memberships m where m.org_id=o.org_id and m.person_id=auth.uid() and m.active)
      or exists(select from public.activity_log l where l.resource=o.id and l.actor=auth.uid() and l.event in('order.quoted','order.delivered'))
      or auth.uid()=d.provider then raise insufficient_privilege; end if;
    if d.reviewer=auth.uid() and d.decision=operation and d.decision_ref=trim(proof) then return; end if;
    if d.decision is not null or o.status<>'disputed' then raise insufficient_privilege; end if;
    next_state:=case when operation='resume' then d.prior_state else 'accepted' end;
    update global_private.order_disputes set reviewer=auth.uid(),decision=operation,decision_ref=trim(proof),decided_at=clock_timestamp() where id=item;
    update public.service_orders set status=next_state,delivery_ref=case when next_state='delivered' then d.delivery_ref else null end where id=o.id;
    update public.service_requests set status=next_state where id=o.request_id;
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.dispute_'||operation,item);
end $$;

create function public.global_order_disputes(target uuid,review_desk boolean) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.verified() or review_desk is null or (review_desk and (target is not null or not coalesce(global_private.executive(),false))) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'order',o.id,'subject',r.subject,'reason',d.reason,'proof',d.customer_ref,
    'scope',d.accepted_scope,'amount',d.amount::text,'currency',d.currency,'delivery',d.delivery_ref,'previous',d.prior_state,
    'response',d.response,'decision',d.decision,'decisionRef',d.decision_ref,'at',d.opened_at,
    'respond',target=o.org_id and not review_desk and auth.uid()<>d.customer and d.provider is null and d.decision is null,
    'review',review_desk and d.decision is null and auth.uid()<>d.customer and auth.uid() is distinct from d.provider
      and not exists(select from public.memberships m where m.org_id=o.org_id and m.person_id=auth.uid() and m.active)
      and not exists(select from public.activity_log l where l.resource=o.id and l.actor=auth.uid() and l.event in('order.quoted','order.delivered')))
    order by d.opened_at desc),'[]') from global_private.order_disputes d join public.service_orders o on o.id=d.order_id
    join public.service_offers f on f.id=o.offer_id join public.service_requests r on r.id=o.request_id
    where review_desk or (target is null and d.customer=auth.uid()) or
      (target=o.org_id and global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil')));
end $$;
revoke all on function public.global_order_dispute_file(uuid,uuid,text,text),public.global_order_dispute_decide(uuid,text,text),
  public.global_order_disputes(uuid,boolean) from public,anon,authenticated;
grant execute on function public.global_order_dispute_file(uuid,uuid,text,text),public.global_order_dispute_decide(uuid,text,text),
  public.global_order_disputes(uuid,boolean) to authenticated;
commit;
