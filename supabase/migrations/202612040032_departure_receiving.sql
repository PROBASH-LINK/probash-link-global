begin;
create table global_private.departure_rules (
  org_id uuid references public.organizations, workflow uuid, position integer,
  bmet_required boolean not null, receiver_required boolean not null, registered_at timestamptz not null default now(),
  primary key(org_id,workflow,position),foreign key(workflow,position) references public.country_stages(workflow_id,position)
);
create table global_private.flight_legs (
  id uuid primary key, case_id uuid not null, position integer not null, flight text not null check(length(trim(flight)) between 2 and 16),
  origin text not null check(origin ~ '^[A-Z]{3}$'), destination text not null check(destination ~ '^[A-Z]{3}$'),
  depart_at timestamptz not null, arrive_at timestamptz not null, ticket_ref text not null check(length(trim(ticket_ref)) between 4 and 140),
  bmet_ref text check(length(trim(bmet_ref)) between 4 and 140), representative uuid references auth.users,
  contact_ref text check(length(trim(contact_ref)) between 4 and 140), state text not null default 'scheduled'
    check(state in ('scheduled','cancelled','departed','received')), departure_ref text, arrival_ref text,
  release_ref text, released_by uuid references auth.users, booked_by uuid not null references auth.users, departed_on timestamptz, received_on timestamptz,
  foreign key(case_id,position) references public.case_stages(case_id,position),
  check(origin<>destination and isfinite(depart_at) and isfinite(arrive_at) and arrive_at>depart_at)
);
create unique index one_current_flight_leg on global_private.flight_legs(case_id,position) where state<>'cancelled';
alter table global_private.departure_rules enable row level security;
alter table global_private.flight_legs enable row level security;
revoke all on global_private.departure_rules,global_private.flight_legs from public,anon,authenticated;
create function global_private.eligible_receivers(target uuid) returns table(person uuid) language sql stable security definer set search_path='' as $$
  select m.person_id from public.memberships m join public.organizations o on o.id=m.org_id and o.active
    join public.permission_grants g using(org_id,person_id) join public.entitlements e on e.org_id=m.org_id and e.module='M17'
    join auth.users u on u.id=m.person_id and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
    where m.org_id=target and m.active and g.permission='receiving.accept' and (g.expires_at is null or g.expires_at>now())
    and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
$$;

create function public.global_flight_plan(target uuid,item uuid,step integer,attempt uuid,number_text text,from_airport text,to_airport text,
  departure timestamptz,arrival timestamptz,ticket text,bmet text,receiver uuid) returns void language plpgsql security definer set search_path='' as $$
declare r global_private.departure_rules; earlier global_private.flight_legs; applicant uuid;
begin
  if not global_private.allowed(target,'M16','stage.record') then raise insufficient_privilege; end if;
  select rules.* into r from global_private.departure_rules rules join public.employment_cases c on (c.owner_org,c.workflow_id)=(rules.org_id,rules.workflow)
    join public.country_workflows w on w.id=c.workflow_id and w.approved join public.case_stages s on s.case_id=c.id and s.position=rules.position
    where c.id=item and c.status='active' and c.owner_org=target and s.position=step and s.domain='M16' and s.responsible=auth.uid()
    and s.recorded_at is null and not exists(select 1 from public.case_stages b where b.case_id=item and b.position<step and b.verified_at is null)
    for update of c;
  if not found or (r.bmet_required and nullif(trim(bmet),'') is null) or (r.receiver_required and receiver is null) then raise insufficient_privilege; end if;
  select a.applicant_id into applicant from public.applications a join public.employment_cases c on c.application_id=a.id where c.id=item;
  if applicant=auth.uid() or (receiver is not null and (receiver in (applicant,auth.uid()) or not exists(
    select 1 from global_private.eligible_receivers(target) e where e.person=receiver))) then raise insufficient_privilege; end if;
  select * into earlier from global_private.flight_legs where id=attempt;
  if found then
    if (earlier.case_id,earlier.position,earlier.flight,earlier.origin,earlier.destination,earlier.depart_at,earlier.arrive_at,earlier.ticket_ref,earlier.bmet_ref,earlier.representative,earlier.booked_by)
      is distinct from (item,step,trim(number_text),from_airport,to_airport,departure,arrival,trim(ticket),nullif(trim(bmet),''),receiver,auth.uid())
      then raise exception 'Ticket changed' using errcode='40001'; end if;
    return;
  end if;
  insert into global_private.flight_legs(id,case_id,position,flight,origin,destination,depart_at,arrive_at,ticket_ref,bmet_ref,representative,booked_by)
    values(attempt,item,step,trim(number_text),from_airport,to_airport,departure,arrival,trim(ticket),nullif(trim(bmet),''),receiver,auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'flight.scheduled',attempt);
end $$;
create function global_private.flight_stage_gate() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.domain='M16' and new.evidence is not null and exists(select 1 from global_private.departure_rules r join public.employment_cases c
    on (c.owner_org,c.workflow_id)=(r.org_id,r.workflow) where c.id=new.case_id and r.position=new.position and r.registered_at<=coalesce(old.recorded_at,now()))
    and not exists(select 1 from global_private.flight_legs l where l.case_id=new.case_id and l.position=new.position
      and l.state in ('departed','received') and l.departure_ref=new.evidence) then raise exception 'Departure evidence required' using errcode='23514'; end if;
  return new;
end $$;
create trigger require_departure_proof before update of evidence,verified_at on public.case_stages for each row execute function global_private.flight_stage_gate();
create function public.global_flight_step(target uuid,leg uuid,operation text,proof text) returns void language plpgsql security definer set search_path='' as $$
declare l global_private.flight_legs; s public.case_stages; r global_private.departure_rules;
begin
  if proof is null or length(trim(proof)) not between 4 and 140 or not global_private.verified() then raise insufficient_privilege; end if;
  select f.* into l from global_private.flight_legs f join public.employment_cases c on c.id=f.case_id
    where f.id=leg and c.owner_org=target and c.status='active' for update of c,f;
  if not found then raise insufficient_privilege; end if;
  select * into s from public.case_stages where case_id=l.case_id and position=l.position;
  select rules.* into r from global_private.departure_rules rules join public.employment_cases c on (c.owner_org,c.workflow_id)=(rules.org_id,rules.workflow)
    where c.id=l.case_id and rules.position=l.position;
  if not found then raise insufficient_privilege; end if;
  if operation='accept' and l.state='scheduled' and l.representative=auth.uid() and l.contact_ref is null and global_private.allowed(target,'M17','receiving.accept') then
    update global_private.flight_legs set contact_ref=trim(proof) where id=leg;
  elsif operation='approve' and l.state='scheduled' and l.release_ref is null and global_private.allowed(target,'M16','stage.verify')
    and auth.uid() not in (l.booked_by,s.responsible) and auth.uid() is distinct from l.representative
    and not exists(select 1 from public.employment_cases c join public.applications a on a.id=c.application_id where c.id=l.case_id and a.applicant_id=auth.uid())
    and (not r.bmet_required or l.bmet_ref is not null) and (not r.receiver_required or l.contact_ref is not null) then
    update global_private.flight_legs set release_ref=trim(proof),released_by=auth.uid() where id=leg;
  elsif operation='receive' and l.state='departed' and l.representative=auth.uid() and l.contact_ref is not null and global_private.allowed(target,'M17','receiving.accept') then
    update global_private.flight_legs set state='received',arrival_ref=trim(proof),received_on=clock_timestamp() where id=leg;
  elsif s.responsible=auth.uid() and not exists(select 1 from public.employment_cases c join public.applications a on a.id=c.application_id where c.id=l.case_id and a.applicant_id=auth.uid()) and global_private.allowed(target,'M16','stage.record') and l.state='scheduled' then
    if operation='cancel' then
      update global_private.flight_legs set state='cancelled',departure_ref=trim(proof) where id=leg;
    elsif operation='depart' and l.release_ref is not null and auth.uid()<>l.released_by and now()>=l.depart_at and (not r.bmet_required or l.bmet_ref is not null)
      and (not r.receiver_required or l.representative is not null)
      and (l.representative is null or (l.contact_ref is not null and exists(select 1 from global_private.eligible_receivers(target) e where e.person=l.representative)))
      then update global_private.flight_legs set state='departed',departure_ref=trim(proof),departed_on=clock_timestamp() where id=leg;
      perform public.global_stage_record(target,l.case_id,l.position,trim(proof),false);
    else raise insufficient_privilege; end if;
  else raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'flight.'||operation,leg);
end $$;
create function global_private.guard_receiving_closure() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='closed_successfully' and exists(select 1 from global_private.flight_legs f join global_private.departure_rules r
    on r.org_id=new.owner_org and r.workflow=new.workflow_id and r.position=f.position where f.case_id=new.id and r.receiver_required and f.state in ('scheduled','departed'))
    then raise exception 'Airport receiving outstanding' using errcode='23514'; end if;
  return new;
end $$;
create trigger require_airport_receiving before update of status on public.employment_cases for each row execute function global_private.guard_receiving_closure();
revoke all on function global_private.guard_receiving_closure() from public,anon,authenticated;
create function public.global_flight_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select global_private.allowed(target,'M16','stage.record') or global_private.allowed(target,'M16','stage.verify') or global_private.allowed(target,'M17','receiving.accept')
$$;
revoke all on function public.global_flight_access(uuid) from public,anon,authenticated;
grant execute on function public.global_flight_access(uuid) to authenticated;
create function public.global_flight_desk(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',c.id,'step',s.position,'label',s.label,'bmetRequired',r.bmet_required,'receiverRequired',r.receiver_required,
    'plan',l.id is null and rights.officer and s.recorded_at is null and not exists(select 1 from public.case_stages b where b.case_id=c.id and b.position<s.position and b.verified_at is null),
    'officer',rights.officer,'approve',rights.verifier and l.state='scheduled' and l.release_ref is null and auth.uid() not in (l.booked_by,s.responsible) and auth.uid() is distinct from l.representative and (not r.receiver_required or l.contact_ref is not null),'released',l.release_ref is not null,'mine',l.representative=auth.uid() and rights.receiver,'receivers',case when rights.officer and l.id is null then (
      select coalesce(jsonb_agg(jsonb_build_object('id',e.person,'label',coalesce(nullif(p.display_name,''),nullif(m.designation,''),'Representative')) order by p.display_name,e.person),'[]'::jsonb) from global_private.eligible_receivers(target) e join public.memberships m on m.org_id=target and m.person_id=e.person left join global_private.account_profiles p on p.person_id=e.person where e.person not in (a.applicant_id,auth.uid())) end,
    'leg',l.id,'number',l.flight,'origin',l.origin,'destination',l.destination,'departs',l.depart_at,'arrives',l.arrive_at,
    'ticket',case when rights.officer or rights.verifier then l.ticket_ref end,'bmet',case when rights.officer or rights.verifier then l.bmet_ref end,'contact',l.contact_ref is not null,'state',l.state,'arrival',l.arrival_ref)
    order by c.id,s.position),'[]'::jsonb)
  from public.employment_cases c join public.applications a on a.id=c.application_id
    join global_private.departure_rules r on (r.org_id,r.workflow)=(c.owner_org,c.workflow_id)
    join public.case_stages s on s.case_id=c.id and s.position=r.position and s.domain='M16'
    left join global_private.flight_legs l on l.case_id=c.id and l.position=s.position and l.state<>'cancelled'
    cross join lateral(select (s.responsible=auth.uid() and a.applicant_id<>auth.uid() and global_private.allowed(target,'M16','stage.record')) officer,
      global_private.allowed(target,'M17','receiving.accept') receiver,
      (a.applicant_id<>auth.uid() and global_private.allowed(target,'M16','stage.verify')) verifier) rights
    where c.owner_org=target and c.status='active' and (rights.officer or (rights.verifier and l.id is not null) or (rights.receiver and l.representative=auth.uid()))
$$;
revoke all on function global_private.eligible_receivers(uuid),global_private.flight_stage_gate(),public.global_flight_plan(uuid,uuid,integer,uuid,text,text,text,timestamptz,timestamptz,text,text,uuid),public.global_flight_step(uuid,uuid,text,text),public.global_flight_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_flight_plan(uuid,uuid,integer,uuid,text,text,text,timestamptz,timestamptz,text,text,uuid),public.global_flight_step(uuid,uuid,text,text),public.global_flight_desk(uuid) to authenticated;
commit;
