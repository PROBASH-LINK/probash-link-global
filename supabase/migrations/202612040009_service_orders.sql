begin;
create table public.service_offers (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 category text not null check(category in ('travel','ticketing','pilgrimage','digital','partnership','recruitment')),
 title text not null, agreement_ref text not null, approved boolean not null default false, valid_until timestamptz not null,
 unique(org_id,id),unique(org_id,category,title)
);
create table public.service_orders (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, offer_id uuid not null, request_id uuid unique not null references public.service_requests,
 status text not null default 'requested' check(status in ('requested','quoted','accepted','delivered','completed','disputed')),
 scope_of_work text check(length(scope_of_work) between 10 and 2000), amount numeric(16,2) check(amount>0), currency text check(currency ~ '^[A-Z]{3}$'),
 quote_expires timestamptz, delivery_ref text check(length(delivery_ref) between 4 and 180), created_at timestamptz not null default now(),
 foreign key(org_id,offer_id) references public.service_offers(org_id,id)
);
alter table public.service_offers enable row level security;
alter table public.service_orders enable row level security;
revoke all on public.service_offers,public.service_orders from public,anon,authenticated;
create function global_private.offer_domain(category text) returns text language sql immutable set search_path='' as $$
 select case category when 'travel' then 'M23' when 'ticketing' then 'M23' when 'pilgrimage' then 'M24' when 'digital' then 'M25' when 'partnership' then 'M06' when 'recruitment' then 'M10' end $$;
create function global_private.offer_live(f public.service_offers) returns boolean language sql stable security definer set search_path='' as $$
 select f.approved and f.valid_until>now() and exists(select 1 from public.organizations g join public.entitlements e on e.org_id=g.id where g.id=f.org_id and g.active and g.directory_visible and e.module=global_private.offer_domain(f.category) and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())) $$;
revoke all on function global_private.offer_domain(text),global_private.offer_live(public.service_offers) from public,anon,authenticated;
create function public.global_order_options() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'category',r.service,'title',r.subject)) from public.service_requests r where global_private.verified() and r.requester_id=auth.uid() and r.service<>'complaint' and not exists(select 1 from public.service_orders s where s.request_id=r.id)),'[]'::jsonb),
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'category',f.category,'title',f.title,'organization',g.display_name)) from public.service_offers f join public.organizations g on g.id=f.org_id where global_private.verified() and global_private.offer_live(f)),'[]'::jsonb)) $$;
create function public.global_order_open(request_ref uuid, offer uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r public.service_requests; f public.service_offers; saved uuid;
begin
 if not global_private.verified() then raise insufficient_privilege;end if;
 select * into r from public.service_requests where id=request_ref and requester_id=auth.uid() and service<>'complaint' for update;
 select * into f from public.service_offers o where o.id=offer and global_private.offer_live(o) for share;
 if f.id is null or r.id is null or f.category<>r.service then raise insufficient_privilege;end if;
 select id into saved from public.service_orders where request_id=r.id and offer_id=f.id;if saved is not null then return saved;end if;
 insert into public.service_orders(org_id,offer_id,request_id) values(f.org_id,f.id,r.id) returning id into saved;
 update public.service_requests set org_id=f.org_id,status='requested' where id=r.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),f.org_id,'order.opened',saved);return saved;
end $$;
create function public.global_order_quote(target uuid,item uuid, details text, price numeric, unit text, expires timestamptz) returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; f public.service_offers;
begin
 select * into o from public.service_orders where id=item and org_id=target for update;
 select * into f from public.service_offers where id=o.offer_id;
 if o.id is null or o.status<>'requested' or not global_private.offer_live(f) or not global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil') then raise insufficient_privilege;end if;
 if price is null or price<=0 or price<>round(price,2) or price::text in ('NaN','Infinity','-Infinity') or expires is null or expires<=now() or expires>f.valid_until or details is null or unit is null then raise exception 'Invalid quotation';end if;
 update public.service_orders set status='quoted',scope_of_work=trim(details),amount=price,currency=unit,quote_expires=expires where id=item;
 update public.service_requests set status='quoted' where id=o.request_id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'order.quoted',item);
end $$;
create function public.global_order_step(item uuid, next_status text, evidence_ref text) returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; f public.service_offers; owner uuid; permitted boolean;
begin
 if not global_private.verified() then raise insufficient_privilege;end if;
 select * into o from public.service_orders where id=item for update;
 select * into f from public.service_offers where id=o.offer_id;
 select requester_id into owner from public.service_requests where id=o.request_id;
 permitted:=case
 when o.status='quoted' and next_status='accepted' then owner=auth.uid() and o.quote_expires>now() and global_private.offer_live(f)
 when o.status='accepted' and next_status='delivered' then owner<>auth.uid() and global_private.allowed(o.org_id,global_private.offer_domain(f.category),'order.fulfil') and evidence_ref is not null
 when o.status='delivered' and next_status='completed' then owner=auth.uid()
 when o.status in ('accepted','delivered') and next_status='disputed' then owner=auth.uid() else false end;
 if not coalesce(permitted,false) then raise insufficient_privilege; end if;
 update public.service_orders set status=next_status,delivery_ref=case when next_status='delivered' then trim(evidence_ref) else delivery_ref end where id=item;
 update public.service_requests set status=next_status where id=o.request_id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.'||next_status,item);
end $$;
create function public.global_orders(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',r.subject,'category',f.category,'provider',g.display_name,'status',o.status,'scope',o.scope_of_work,'amount',o.amount::text,'currency',o.currency,'expires',o.quote_expires,'delivery',o.delivery_ref,'mine',r.requester_id=auth.uid()) order by o.created_at desc),'[]'::jsonb)
 from public.service_orders o join public.service_requests r on r.id=o.request_id join public.service_offers f on f.id=o.offer_id join public.organizations g on g.id=o.org_id
 where global_private.verified() and ((target is null and r.requester_id=auth.uid()) or (target=o.org_id and global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil'))) $$;
revoke all on function public.global_order_options(),public.global_order_open(uuid,uuid),public.global_order_quote(uuid,uuid,text,numeric,text,timestamptz),public.global_order_step(uuid,text,text),public.global_orders(uuid) from public,anon,authenticated;
grant execute on function public.global_order_options(),public.global_order_open(uuid,uuid),public.global_order_quote(uuid,uuid,text,numeric,text,timestamptz),public.global_order_step(uuid,text,text),public.global_orders(uuid) to authenticated;
create function public.global_order_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from unnest(array['M06','M10','M23','M24','M25']) d where global_private.allowed(target,d,'order.fulfil')) $$;
create function public.global_workspace_access(target uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('orders',public.global_order_access(target),'cases',public.global_case_access(target),'finance',public.global_finance_access(target),'processing',public.global_processing_access(target),'crm',public.global_crm_access(target)) $$;
revoke all on function public.global_order_access(uuid),public.global_workspace_access(uuid) from public,anon,authenticated;
grant execute on function public.global_order_access(uuid),public.global_workspace_access(uuid) to authenticated;
commit;