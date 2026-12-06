begin;
alter table public.service_orders add column ticket_evidence_required boolean not null default false;
create function global_private.mark_ticket_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.ticket_evidence_required:=exists(select from public.service_offers where id=new.offer_id and category='ticketing');
  return new;
end $$;
create trigger ticket_order_requirement before insert on public.service_orders for each row execute function global_private.mark_ticket_order();

create table global_private.ticket_segments (
  id uuid primary key, order_id uuid not null references public.service_orders, recorded_by uuid not null references auth.users,
  traveler_ref text not null check(length(traveler_ref) between 2 and 80), supplier text not null check(length(supplier) between 2 and 100),
  booking_ref text not null check(booking_ref ~ '^[A-Z0-9]{5,12}$'), ticket_ref text not null check(length(ticket_ref) between 4 and 60),
  flight text not null check(length(flight) between 3 and 12), origin text not null check(origin ~ '^[A-Z]{3}$'), destination text not null check(destination ~ '^[A-Z]{3}$'),
  departs timestamptz not null, arrives timestamptz not null, evidence text not null check(length(evidence) between 4 and 140),
  recorded_at timestamptz not null default now(), check(origin<>destination and isfinite(departs) and isfinite(arrives) and arrives>departs),
  unique(order_id,ticket_ref,flight,origin,departs)
);
alter table global_private.ticket_segments enable row level security;
revoke all on global_private.ticket_segments from public,anon,authenticated;

create function public.global_ticket_record(target uuid,item uuid,attempt uuid,traveler text,supplier_name text,booking text,ticket text,
  flight_no text,from_airport text,to_airport text,departure timestamptz,arrival timestamptz,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; prior global_private.ticket_segments;
begin
  if not global_private.allowed(target,'M23','order.fulfil') then raise insufficient_privilege; end if;
  select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id join public.service_requests r on r.id=s.request_id
    where s.id=item and s.org_id=target and f.category in ('travel','ticketing') and r.requester_id<>auth.uid() for update of s;
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.ticket_segments where id=attempt;
  if found then
    if (prior.order_id,prior.recorded_by,prior.traveler_ref,prior.supplier,prior.booking_ref,prior.ticket_ref,prior.flight,prior.origin,prior.destination,
        prior.departs,prior.arrives,prior.evidence) is not distinct from
       (item,auth.uid(),trim(traveler),trim(supplier_name),upper(trim(booking)),trim(ticket),upper(trim(flight_no)),upper(trim(from_airport)),upper(trim(to_airport)),departure,arrival,trim(proof)) then return; end if;
    raise insufficient_privilege;
  end if;
  if o.status<>'accepted' then raise insufficient_privilege; end if;
  insert into global_private.ticket_segments(id,order_id,recorded_by,traveler_ref,supplier,booking_ref,ticket_ref,flight,origin,destination,departs,arrives,evidence)
    values(attempt,item,auth.uid(),trim(traveler),trim(supplier_name),upper(trim(booking)),trim(ticket),upper(trim(flight_no)),upper(trim(from_airport)),upper(trim(to_airport)),departure,arrival,trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'travel.ticket_recorded',attempt);
end $$;
create function global_private.require_ticket_evidence() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from global_private.ticket_segments where order_id=new.id) then raise exception 'A supplier-issued ticket segment is required' using errcode='23514'; end if;
  return new;
end $$;
create trigger ticket_order_delivery before update of status on public.service_orders for each row
  when (new.status='delivered' and old.status<>new.status and new.ticket_evidence_required) execute function global_private.require_ticket_evidence();

create function public.global_ticket_itineraries(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('order',s.id,'required',s.ticket_evidence_required,'segments',coalesce((
    select jsonb_agg(jsonb_build_object('id',t.id,'traveler',t.traveler_ref,'supplier',t.supplier,'booking',t.booking_ref,'ticket',t.ticket_ref,'flight',t.flight,
      'origin',t.origin,'destination',t.destination,'departs',t.departs,'arrives',t.arrives) order by t.departs,t.traveler_ref,t.id)
    from global_private.ticket_segments t where t.order_id=s.id),'[]')) order by s.id),'[]')
  from public.service_orders s join public.service_offers f on f.id=s.offer_id join public.service_requests r on r.id=s.request_id
  where f.category in ('travel','ticketing') and global_private.verified() and ((target is null and r.requester_id=auth.uid()) or (target=s.org_id and global_private.allowed(target,'M23','order.fulfil')))
$$;
revoke all on function global_private.mark_ticket_order(),global_private.require_ticket_evidence(),public.global_ticket_itineraries(uuid),public.global_ticket_record(uuid,uuid,uuid,text,text,text,text,text,text,text,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.global_ticket_itineraries(uuid),public.global_ticket_record(uuid,uuid,uuid,text,text,text,text,text,text,text,timestamptz,timestamptz,text) to authenticated;
commit;
