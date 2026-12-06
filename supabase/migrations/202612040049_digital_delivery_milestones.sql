begin;
create table global_private.delivery_milestones (
  id uuid primary key, order_id uuid not null references public.service_orders, label text not null check(length(label) between 4 and 180),
  due date not null, maker uuid not null references auth.users, state text not null default 'planned' check(state in ('planned','submitted','changes_requested','accepted')),
  revision integer not null default 0
);
create index delivery_milestones_order on global_private.delivery_milestones(order_id);
create table global_private.delivery_reviews (
  milestone uuid not null references global_private.delivery_milestones, revision integer not null, actor uuid not null references auth.users,
  state text not null, note text not null check(length(note) between 4 and 180), recorded_at timestamptz not null default now(), primary key(milestone,revision)
);
alter table global_private.delivery_milestones enable row level security;
alter table global_private.delivery_reviews enable row level security;
revoke all on global_private.delivery_milestones,global_private.delivery_reviews from public,anon,authenticated;

create function public.global_delivery_milestone(target uuid,item uuid,milestone_id uuid,expected integer,decision text,detail text,due_date date)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; m global_private.delivery_milestones; customer uuid; provider boolean;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id where s.id=item and f.category='digital' for update of s;
  select requester_id into customer from public.service_requests where id=o.request_id;
  provider:=coalesce(o.org_id=target and auth.uid()<>customer and global_private.allowed(target,'M25','order.fulfil'),false);
  if o.id is null or not (provider or (target is null and customer=auth.uid())) then raise insufficient_privilege; end if;
  select * into m from global_private.delivery_milestones where id=milestone_id and order_id=item;
  if decision='planned' then
    if not provider then raise insufficient_privilege; end if;
    if m.id is not null and (m.maker,m.label,m.due) is not distinct from (auth.uid(),trim(detail),due_date) then return; end if;
    if o.status<>'requested' or expected is distinct from 0 or due_date is null or not isfinite(due_date) or due_date<current_date then raise insufficient_privilege; end if;
    insert into global_private.delivery_milestones(id,order_id,label,due,maker) values(milestone_id,item,trim(detail),due_date,auth.uid());
  else
    if m.id is null or expected is null or decision is null or not (
      (provider and decision='submitted') or (target is null and customer=auth.uid() and decision in ('changes_requested','accepted'))
    ) then raise insufficient_privilege; end if;
    if exists(select from global_private.delivery_reviews h where h.milestone=m.id and h.revision=expected+1 and h.actor=auth.uid() and h.state=decision and h.note=trim(detail)) then return; end if;
    if o.status<>'accepted' or m.revision<>expected or not ((decision='submitted' and m.state in ('planned','changes_requested'))
      or (decision in ('accepted','changes_requested') and m.state='submitted')) then raise insufficient_privilege; end if;
    insert into global_private.delivery_reviews(milestone,revision,actor,state,note) values(m.id,expected+1,auth.uid(),decision,trim(detail));
    update global_private.delivery_milestones set revision=expected+1,state=decision where id=m.id;
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.milestone_'||decision,milestone_id);
end $$;
create function global_private.require_accepted_milestones() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select from global_private.delivery_milestones m where m.order_id=new.id and m.state<>'accepted') then
    raise exception 'Client acceptance of outstanding milestones is required' using errcode='23514';
  end if;
  return new;
end $$;
create trigger service_order_delivery_check before update of status on public.service_orders for each row
 when (new.status in ('delivered','completed') and old.status<>new.status) execute function global_private.require_accepted_milestones();
revoke all on function global_private.require_accepted_milestones(),public.global_delivery_milestone(uuid,uuid,uuid,integer,text,text,date) from public,anon,authenticated;
grant execute on function public.global_delivery_milestone(uuid,uuid,uuid,integer,text,text,date) to authenticated;

create or replace function public.global_orders(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',r.subject,'category',f.category,'provider',g.display_name,'status',o.status,'scope',o.scope_of_work,'amount',o.amount::text,'currency',o.currency,'expires',o.quote_expires,'delivery',o.delivery_ref,'mine',r.requester_id=auth.uid(),'milestones',(select coalesce(jsonb_agg(jsonb_build_object(
   'id',m.id,'label',m.label,'due',m.due,'state',m.state,'revision',m.revision,
   'history',(select coalesce(jsonb_agg(jsonb_build_object('state',h.state,'note',h.note,'revision',h.revision) order by h.revision),'[]') from global_private.delivery_reviews h where h.milestone=m.id))
   order by m.due,m.id),'[]') from global_private.delivery_milestones m where m.order_id=o.id)) order by o.created_at desc),'[]'::jsonb)
 from public.service_orders o join public.service_requests r on r.id=o.request_id join public.service_offers f on f.id=o.offer_id join public.organizations g on g.id=o.org_id
 where global_private.verified() and ((target is null and r.requester_id=auth.uid()) or (target=o.org_id and global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil'))) $$;
commit;
