begin;

create table global_private.tour_packages (
 id uuid primary key, org_id uuid not null, offer_id uuid not null,
 title text not null check(length(title) between 2 and 120), itinerary text[] not null,
 starts_on date not null, ends_on date not null, maker uuid not null references auth.users,
 proposed_at timestamptz not null default clock_timestamp(), reviewer uuid references auth.users,
 reviewed_at timestamptz, decision text check(decision in ('approved','declined')),
 proof text check(length(proof) between 4 and 180),
 foreign key(org_id,offer_id) references public.service_offers(org_id,id),
 unique(org_id,offer_id,id), check(ends_on-starts_on between 0 and 30),
 check(cardinality(itinerary)=ends_on-starts_on+1), check(maker<>reviewer),
 check((reviewer is null)=(reviewed_at is null)), check((reviewer is null)=(decision is null)), check((reviewer is null)=(proof is null))
);
create index tour_packages_by_offer on global_private.tour_packages(org_id,offer_id,starts_on);
create table global_private.tour_quotes (
 order_id uuid primary key references public.service_orders,
 org_id uuid not null, offer_id uuid not null, package_id uuid not null,
 foreign key(org_id,offer_id,package_id) references global_private.tour_packages(org_id,offer_id,id)
);
alter table global_private.tour_quotes enable row level security;
revoke all on global_private.tour_quotes from public,anon,authenticated;
create table global_private.tour_bookings (
 order_id uuid primary key references public.service_orders,
 org_id uuid not null, offer_id uuid not null, package_id uuid not null,
 traveler uuid not null references auth.users, consent_ref text not null check(length(consent_ref) between 4 and 180),
 total numeric(16,2) not null, currency text not null, booked_at timestamptz not null default clock_timestamp(),
 foreign key(org_id,offer_id,package_id) references global_private.tour_packages(org_id,offer_id,id)
);
alter table global_private.tour_packages enable row level security;
alter table global_private.tour_bookings enable row level security;
revoke all on global_private.tour_packages,global_private.tour_bookings from public,anon,authenticated;

create function public.global_tour_propose(target uuid,offer uuid,attempt uuid,label text,start_day date,end_day date,days text[])
 returns void language plpgsql security definer set search_path='' as $$
declare selected text[]; p global_private.tour_packages;
begin
 if not coalesce(global_private.allowed(target,'M23','order.fulfil'),false) or not exists(
  select from public.service_offers f where (f.org_id,f.id)=(target,offer) and f.category='travel' and global_private.offer_live(f)
 ) then raise insufficient_privilege;end if;
 if start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day) or start_day<(now() at time zone 'UTC')::date
  or end_day-start_day not between 0 and 30 or days is null or cardinality(days)<>end_day-start_day+1
  or array_position(days,null) is not null or exists(select from unnest(days) d where length(trim(d)) not between 4 and 220)
 then raise check_violation;end if;
 select array_agg(trim(day) order by position) into selected from unnest(days) with ordinality d(day,position);
 insert into global_private.tour_packages(id,org_id,offer_id,title,itinerary,starts_on,ends_on,maker)
 values(attempt,target,offer,trim(label),selected,start_day,end_day,auth.uid()) on conflict(id) do nothing;
 if not found then
  select * into strict p from global_private.tour_packages where id=attempt;
  if (p.org_id,p.offer_id,p.title,p.itinerary,p.starts_on,p.ends_on,p.maker)
   is not distinct from (target,offer,trim(label),selected,start_day,end_day,auth.uid()) then return;end if;
  raise unique_violation;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'tour.package_proposed',attempt);
end $$;

create function public.global_tour_review(target uuid,item uuid,choice text,evidence text) returns void
language plpgsql security definer set search_path='' as $$
declare p global_private.tour_packages;
begin
 if not coalesce(global_private.allowed(target,'M23','order.fulfil'),false) or (auth.jwt()->>'aal') is distinct from 'aal2'
  or choice is null or choice not in ('approved','declined') or evidence is null or length(trim(evidence)) not between 4 and 180
 then raise insufficient_privilege;end if;
 select * into p from global_private.tour_packages where id=item and org_id=target for update;
 if not found or p.maker=auth.uid() then raise insufficient_privilege;end if;
 if (p.reviewer,p.decision,p.proof) is not distinct from (auth.uid(),choice,trim(evidence)) then return;end if;
 if p.reviewer is not null or (choice='approved' and (p.starts_on<(now() at time zone 'UTC')::date or not exists(
  select from public.service_offers f where f.id=p.offer_id and global_private.offer_live(f)))) then raise check_violation;end if;
 update global_private.tour_packages set reviewer=auth.uid(),reviewed_at=clock_timestamp(),decision=choice,proof=trim(evidence) where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'tour.package_'||choice,item);
end $$;

create function public.global_tour_catalog() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'org',o.display_name,'start',p.starts_on,'end',p.ends_on,'itinerary',p.itinerary)
  order by p.starts_on,p.title,p.id),'[]')
 from global_private.tour_packages p join public.service_offers f on f.id=p.offer_id
 join public.organizations o on o.id=p.org_id where p.decision='approved'
 and p.starts_on>=(now() at time zone 'UTC')::date and global_private.offer_live(f)
$$;

create function public.global_tour_access(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(global_private.allowed(target,'M23','order.fulfil'),false)
$$;
revoke all on function public.global_tour_access(uuid) from public,anon,authenticated;
grant execute on function public.global_tour_access(uuid) to authenticated;

create function public.global_tour_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(global_private.allowed(target,'M23','order.fulfil'),false) then raise insufficient_privilege;end if;
 return jsonb_build_object(
 'offers',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'title',f.title) order by f.title) from public.service_offers f
  where f.org_id=target and f.category='travel' and global_private.offer_live(f)),'[]'),
 'packages',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'start',p.starts_on,'end',p.ends_on,'itinerary',p.itinerary,
  'status',coalesce(p.decision,'under review'),'review',p.reviewer is null and auth.uid()<>p.maker and auth.jwt()->>'aal'='aal2')
  order by p.starts_on,p.title) from global_private.tour_packages p where p.org_id=target),'[]'));
end $$;

create function public.global_tour_quote(target uuid,item uuid,edition uuid,terms text,price numeric,unit text,expires timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders;
begin
 if not coalesce(global_private.allowed(target,'M23','order.fulfil'),false) then raise insufficient_privilege;end if;
 select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id
 where s.id=item and s.org_id=target and r.requester_id<>auth.uid() for update of s;
 if not found or not exists(select from global_private.tour_packages p join public.service_offers f on f.id=p.offer_id
  where p.id=edition and (p.org_id,p.offer_id)=(target,o.offer_id) and p.decision='approved'
  and p.starts_on>=(now() at time zone 'UTC')::date and global_private.offer_live(f)
  and expires<=((p.starts_on+1)::timestamp at time zone 'UTC')) then raise insufficient_privilege;end if;
 perform public.global_order_quote(target,item,terms,price,unit,expires);
 insert into global_private.tour_quotes(order_id,org_id,offer_id,package_id) values(item,target,o.offer_id,edition);
end $$;

create function public.global_tour_order_locks(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(q.order_id),'[]') from global_private.tour_quotes q
 join public.service_orders o on o.id=q.order_id join public.service_requests r on r.id=o.request_id
 where global_private.verified() and ((target is null and r.requester_id=auth.uid())
  or (target=q.org_id and global_private.allowed(target,'M23','order.fulfil')))
$$;

create function global_private.require_tour_booking() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from global_private.tour_quotes q where q.order_id=new.id)
  and not exists(select from global_private.tour_bookings b join global_private.tour_quotes q using(order_id)
    where q.order_id=new.id and (q.package_id,b.total,b.currency)=(b.package_id,new.amount,new.currency))
 then raise check_violation;end if;
 return new;
end $$;
create trigger require_tour_booking before update of status on public.service_orders
 for each row when(old.status='quoted' and new.status='accepted') execute function global_private.require_tour_booking();
revoke all on function global_private.require_tour_booking() from public,anon,authenticated;
revoke all on function public.global_tour_quote(uuid,uuid,uuid,text,numeric,text,timestamptz),public.global_tour_order_locks(uuid) from public,anon,authenticated;
grant execute on function public.global_tour_quote(uuid,uuid,uuid,text,numeric,text,timestamptz),public.global_tour_order_locks(uuid) to authenticated;

create function public.global_tour_order(target uuid,item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.service_orders; booked global_private.tour_bookings; quoted uuid; person uuid; provider boolean;
begin
 select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id where s.id=item and f.category='travel';
 if not found or not global_private.verified() then raise insufficient_privilege;end if;
 select requester_id into strict person from public.service_requests where id=o.request_id;
 provider:=target=o.org_id and global_private.allowed(o.org_id,'M23','order.fulfil') and auth.uid()<>person;
 if not ((target is null and person=auth.uid()) or coalesce(provider,false)) then raise insufficient_privilege;end if;
 select * into booked from global_private.tour_bookings where order_id=item;
 select package_id into quoted from global_private.tour_quotes where order_id=item;
 return jsonb_build_object('status',o.status,'total',o.amount::text,'currency',o.currency,'canQuote',coalesce(provider,false) and o.status='requested',
 'canBook',target is null and quoted is not null and booked.order_id is null and o.status='quoted' and o.quote_expires>now(),
 'booked',booked.package_id,
 'packages',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'start',p.starts_on,'end',p.ends_on,'itinerary',p.itinerary)
  order by p.starts_on,p.title) from global_private.tour_packages p join public.service_offers f on f.id=p.offer_id
  where (p.org_id,p.offer_id)=(o.org_id,o.offer_id) and (p.id=booked.package_id or (
   booked.order_id is null and (quoted is null or p.id=quoted) and p.decision='approved' and p.starts_on>=(now() at time zone 'UTC')::date and global_private.offer_live(f)))),'[]'));
end $$;

create function public.global_tour_book(item uuid,package_id uuid,price numeric,unit text,consent text) returns void
language plpgsql security definer set search_path='' as $$
declare o public.service_orders; p global_private.tour_packages; booked global_private.tour_bookings;
begin
 if not global_private.verified() then raise insufficient_privilege;end if;
 select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id
 join public.service_offers f on f.id=s.offer_id where s.id=item and r.requester_id=auth.uid() and f.category='travel' for update of s;
 if not found then raise insufficient_privilege;end if;
 select * into booked from global_private.tour_bookings where order_id=item;
 if found then
  if (booked.package_id,booked.traveler,booked.total,booked.currency,booked.consent_ref)
   is not distinct from (global_tour_book.package_id,auth.uid(),price,unit,trim(consent)) then return;end if;
  raise unique_violation;
 end if;
 select * into p from global_private.tour_packages where id=package_id and (org_id,offer_id)=(o.org_id,o.offer_id)
  and exists(select from global_private.tour_quotes q where q.order_id=item and q.package_id=global_tour_book.package_id)
  and decision='approved' and starts_on>=(now() at time zone 'UTC')::date and maker<>auth.uid() and reviewer<>auth.uid();
 if not found or o.status<>'quoted' or o.quote_expires<=now() or (o.amount,o.currency) is distinct from(price,unit)
 then raise check_violation;end if;
 insert into global_private.tour_bookings(order_id,org_id,offer_id,package_id,traveler,consent_ref,total,currency)
 values(item,o.org_id,o.offer_id,p.id,auth.uid(),trim(consent),price,unit);
 perform public.global_order_step(item,'accepted',null);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'tour.booked',item);
end $$;

revoke all on function public.global_tour_catalog(),public.global_tour_desk(uuid),public.global_tour_order(uuid,uuid),
 public.global_tour_propose(uuid,uuid,uuid,text,date,date,text[]),public.global_tour_review(uuid,uuid,text,text),
 public.global_tour_book(uuid,uuid,numeric,text,text) from public,anon,authenticated;
grant execute on function public.global_tour_catalog() to anon,authenticated;
grant execute on function public.global_tour_desk(uuid),public.global_tour_order(uuid,uuid),public.global_tour_propose(uuid,uuid,uuid,text,date,date,text[]),
 public.global_tour_review(uuid,uuid,text,text),public.global_tour_book(uuid,uuid,numeric,text,text) to authenticated;
commit;
