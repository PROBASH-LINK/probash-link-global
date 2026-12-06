begin;
create table global_private.digital_order_changes (
  id uuid primary key, order_id uuid not null references public.service_orders, maker uuid not null references auth.users,
  proposed_at timestamptz not null default now(), expires timestamptz not null,
  old_scope text not null, new_scope text not null check(length(new_scope) between 10 and 2000),
  currency text not null, old_amount numeric(16,2) not null, new_amount numeric(16,2) not null check(new_amount>0),
  reason text not null check(length(reason) between 4 and 180),
  milestone uuid references global_private.delivery_milestones, old_due date, new_due date, milestone_revision integer,
  decision text check(decision in ('accepted','declined','withdrawn','expired')), decided_by uuid references auth.users, decided_at timestamptz, receipt text,
  check((milestone is null)=(new_due is null) and (milestone is null)=(old_due is null) and (milestone is null)=(milestone_revision is null))
);
create unique index digital_order_pending_change on global_private.digital_order_changes(order_id) where decision is null;
alter table global_private.digital_order_changes enable row level security;
revoke all on global_private.digital_order_changes from public,anon,authenticated;

create function public.global_order_change_propose(target uuid,item uuid,attempt uuid,terms text,price numeric,reason_ref text,deadline date,deliverable uuid,new_due_date date)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; m global_private.delivery_milestones; prior global_private.digital_order_changes;
begin
  if not coalesce(global_private.allowed(target,'M25','order.fulfil'),false) then raise insufficient_privilege; end if;
  select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id join public.service_requests r on r.id=s.request_id
    where s.id=item and s.org_id=target and f.category='digital' and r.requester_id<>auth.uid() for update of s;
  if o.id is null then raise insufficient_privilege; end if;
  select * into prior from global_private.digital_order_changes where id=attempt;
  if found then
    if (prior.order_id,prior.maker,prior.new_scope,prior.new_amount,prior.reason,prior.expires,prior.milestone,prior.new_due)
       is not distinct from (item,auth.uid(),trim(terms),price,trim(reason_ref),deadline::timestamp at time zone 'UTC',deliverable,new_due_date) then return; end if;
    raise insufficient_privilege;
  end if;
  if o.status<>'accepted' or deadline is null or not isfinite(deadline) or (deadline::timestamp at time zone 'UTC')<=now()
    or price is null or price::text in ('NaN','Infinity','-Infinity') or price<>round(price,2) or price<=0 then raise insufficient_privilege; end if;
  if deliverable is not null then
    select * into m from global_private.delivery_milestones where id=deliverable and order_id=item and state in ('planned','changes_requested');
    if m.id is null or new_due_date is null or not isfinite(new_due_date) or new_due_date<current_date then raise insufficient_privilege; end if;
  elsif new_due_date is not null then raise insufficient_privilege; end if;
  if (trim(terms),price,new_due_date) is not distinct from (o.scope_of_work,o.amount,m.due) then raise insufficient_privilege; end if;
  update global_private.digital_order_changes set decision='expired',decided_at=now() where order_id=item and decision is null and expires<=now();
  insert into global_private.digital_order_changes(id,order_id,maker,expires,old_scope,new_scope,currency,old_amount,new_amount,reason,milestone,old_due,new_due,milestone_revision)
    values(attempt,item,auth.uid(),deadline::timestamp at time zone 'UTC',o.scope_of_work,trim(terms),o.currency,o.amount,price,trim(reason_ref),deliverable,m.due,new_due_date,m.revision);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'order.change_proposed',attempt);
end $$;

create function public.global_order_change_decide(target uuid,item uuid,proposal uuid,choice text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; c global_private.digital_order_changes; customer uuid;
begin
  if not global_private.verified() or choice is null or choice not in ('accepted','declined','withdrawn')
    or proof is null or length(trim(proof)) not between 4 and 180 then raise insufficient_privilege; end if;
  select * into o from public.service_orders where id=item for update;
  select requester_id into customer from public.service_requests where id=o.request_id;
  select * into c from global_private.digital_order_changes where order_id=item and id=proposal for update;
  if c.id is null then raise insufficient_privilege; end if;
  if choice='withdrawn' then
    if target is distinct from o.org_id or c.maker<>auth.uid() or not global_private.allowed(target,'M25','order.fulfil') then raise insufficient_privilege; end if;
  elsif target is not null or customer<>auth.uid() or c.maker=auth.uid() then raise insufficient_privilege; end if;
  if c.decision is not null then
    if c.decision=choice and c.decided_by=auth.uid() and c.receipt=trim(proof) then return; end if;
    raise insufficient_privilege;
  end if;
  if o.status<>'accepted' or c.expires<=clock_timestamp() then raise insufficient_privilege; end if;
  if choice='accepted' then
    if not exists(select from public.memberships m join public.organizations g on g.id=m.org_id
      join public.permission_grants p using(org_id,person_id) join public.entitlements e using(org_id)
      join auth.users u on u.id=m.person_id where m.org_id=o.org_id and m.person_id=c.maker and m.active and g.active
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and p.permission='order.fulfil' and (p.expires_at is null or p.expires_at>now()) and e.module='M25'
      and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())) then raise insufficient_privilege; end if;
    if (o.scope_of_work,o.currency,o.amount) is distinct from (c.old_scope,c.currency,c.old_amount) then raise insufficient_privilege; end if;
    if c.milestone is not null then
      update global_private.delivery_milestones set due=c.new_due where id=c.milestone and order_id=item and due=c.old_due and revision=c.milestone_revision and state in ('planned','changes_requested');
      if not found then raise insufficient_privilege; end if;
    end if;
    update public.service_orders set scope_of_work=c.new_scope,amount=c.new_amount where id=item;
  end if;
  update global_private.digital_order_changes set decision=choice,decided_by=auth.uid(),decided_at=clock_timestamp(),receipt=trim(proof) where id=c.id;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.change_'||choice,c.id);
end $$;
revoke all on function public.global_order_change_propose(uuid,uuid,uuid,text,numeric,text,date,uuid,date),public.global_order_change_decide(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_order_change_propose(uuid,uuid,uuid,text,numeric,text,date,uuid,date),public.global_order_change_decide(uuid,uuid,uuid,text,text) to authenticated;

create or replace function public.global_orders(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',r.subject,'category',f.category,'provider',g.display_name,'status',o.status,'scope',o.scope_of_work,'amount',o.amount::text,'currency',o.currency,'expires',o.quote_expires,'delivery',o.delivery_ref,'mine',r.requester_id=auth.uid(),'changes',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'beforeScope',c.old_scope,'scope',c.new_scope,
    'beforePrice',c.old_amount::text,'price',c.new_amount::text,'currency',c.currency,'reason',c.reason,'mine',c.maker=auth.uid(),'expires',c.expires,
    'milestone',m.label,'beforeDue',c.old_due,'due',c.new_due,'receipt',c.receipt,
    'state',coalesce(c.decision,case when c.expires<=now() or o.status<>'accepted' then 'expired' else 'pending' end))
    order by c.proposed_at desc),'[]') from global_private.digital_order_changes c left join global_private.delivery_milestones m on m.id=c.milestone where c.order_id=o.id),
    'milestones',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'label',m.label,'due',m.due,'state',m.state,'revision',m.revision,
   'history',(select coalesce(jsonb_agg(jsonb_build_object('state',h.state,'note',h.note,'revision',h.revision) order by h.revision),'[]') from global_private.delivery_reviews h where h.milestone=m.id))
   order by m.due,m.id),'[]') from global_private.delivery_milestones m where m.order_id=o.id)) order by o.created_at desc),'[]'::jsonb)
 from public.service_orders o join public.service_requests r on r.id=o.request_id join public.service_offers f on f.id=o.offer_id join public.organizations g on g.id=o.org_id
 where global_private.verified() and ((target is null and r.requester_id=auth.uid()) or (target=o.org_id and global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil'))) $$;
commit;
