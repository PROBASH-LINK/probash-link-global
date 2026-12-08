begin;

alter table global_private.receiving_contacts
  add column pickup text check(length(pickup) between 2 and 240),
  add column accommodation text check(length(accommodation) between 2 and 240),
  add column emergency_phone text check(emergency_phone ~ '^[+][1-9][0-9]{6,14}$');

create function public.global_receiving_contact_v2(target uuid, flight_id uuid, expected integer, operation text,
  contact_name text, phone text, proof text, pickup text, accommodation text, emergency_phone text) returns void language plpgsql security definer set search_path='' as $$
declare f global_private.flight_legs; latest global_private.receiving_contacts; duty uuid; traveler uuid;
begin
  if not coalesce(global_private.verified(),false) then raise insufficient_privilege; end if;
  select l.* into f from global_private.flight_legs l join public.employment_cases c on c.id=l.case_id
    where l.id=flight_id and c.owner_org=target and c.status='active' and l.state in ('scheduled','departed') for update of c,l;
  if not found or not exists(select from global_private.eligible_receivers(target) where person=f.representative)
    then raise insufficient_privilege; end if;
  select a.applicant_id,s.responsible into traveler,duty from public.employment_cases c join public.applications a on a.id=c.application_id and a.org_id=c.owner_org
    join public.case_stages s on s.case_id=c.id and s.position=f.position where c.id=f.case_id;
  if not found or traveler=auth.uid() then raise insufficient_privilege; end if;
  select * into latest from global_private.receiving_contacts where leg=f.id order by revision desc limit 1;
  if operation='share' and f.representative=auth.uid() and global_private.allowed(target,'M17','receiving.accept') then
    if latest.representative=auth.uid() and latest.label=trim(contact_name) and latest.business_phone=trim(phone)
      and latest.pickup is not distinct from nullif(trim(pickup),'')
      and latest.accommodation is not distinct from nullif(trim(accommodation),'')
      and latest.emergency_phone is not distinct from nullif(trim(emergency_phone),'')
      and expected in (latest.revision,latest.revision-1) then return; end if;
    if expected is distinct from coalesce(latest.revision,0) then raise serialization_failure; end if;
    insert into global_private.receiving_contacts(leg,revision,representative,label,business_phone,pickup,accommodation,emergency_phone)
      values(f.id,expected+1,auth.uid(),trim(contact_name),trim(phone),nullif(trim(pickup),''),
        nullif(trim(accommodation),''),nullif(trim(emergency_phone),''));
  elsif operation='verify' and auth.uid() not in (f.booked_by,f.representative,duty)
    and global_private.allowed(target,'M16','stage.verify') and latest.representative=f.representative then
    if expected is distinct from latest.revision then raise serialization_failure; end if;
    if latest.reviewer=auth.uid() and latest.evidence=trim(proof) then return; end if;
    if latest.reviewer is not null or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
    update global_private.receiving_contacts set reviewer=auth.uid(),verified_at=clock_timestamp(),evidence=trim(proof)
      where leg=f.id and revision=expected;
  else raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'receiving.contact_'||operation,f.id);
end $$;


-- Keep the prior contact-only API callable. An old client resubmitting an unchanged
-- contact must not erase arrangements. The flight update lock serializes all revisions.
create or replace function public.global_receiving_contact(target uuid, flight_id uuid, expected integer, operation text,
  contact_name text, phone text, proof text) returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.receiving_contacts;
begin
  if operation='share' then
    select r.* into prior from global_private.receiving_contacts r
      where r.leg=flight_id and r.representative=auth.uid() and r.revision=expected;
  end if;
  perform public.global_receiving_contact_v2(target,flight_id,expected,operation,contact_name,phone,proof,
    prior.pickup,prior.accommodation,prior.emergency_phone);
end $$;

create or replace function public.global_flight_contact_desk(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(x || jsonb_build_object('cardRevision',coalesce(v.revision,0),
    'cardName',case when (x->>'mine')::boolean or rights.verifier then v.label end,
    'cardPhone',case when (x->>'mine')::boolean or rights.verifier then v.business_phone end,
    'receivingArrangements',case when (x->>'mine')::boolean or rights.verifier then jsonb_build_object(
      'pickup',v.pickup,'accommodation',v.accommodation,'emergencyPhone',v.emergency_phone) end,
    'arrivalArrangementsEnabled',true,
    'cardVerified',v.reviewer is not null,'reviewCard',rights.verifier and v.revision is not null and v.reviewer is null)
    order by pos),'[]')
  from jsonb_array_elements(public.global_flight_desk(target)) with ordinality visible(x,pos)
  left join global_private.flight_legs l on l.id=(x->>'leg')::uuid
  left join public.employment_cases c on c.id=l.case_id
  left join public.applications a on a.id=c.application_id
  left join public.case_stages s on s.case_id=c.id and s.position=l.position
  left join lateral (select * from global_private.receiving_contacts where leg=l.id and representative=l.representative order by revision desc limit 1) v on true
  cross join lateral (select l.state in ('scheduled','departed') and auth.uid() not in (l.booked_by,l.representative,s.responsible,a.applicant_id)
    and global_private.allowed(target,'M16','stage.verify') as verifier) rights
$$;

create or replace function public.global_my_receiving_contacts(item uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('flight',l.flight,'destination',l.destination,'name',v.label,'phone',v.business_phone,
    'receivingArrangements',jsonb_build_object('pickup',v.pickup,'accommodation',v.accommodation,'emergencyPhone',v.emergency_phone))
    order by l.depart_at,l.id),'[]')
  from public.employment_cases c join public.applications a on a.id=c.application_id and a.org_id=c.owner_org
  join global_private.flight_legs l on l.case_id=c.id
  join lateral (select * from global_private.receiving_contacts where leg=l.id order by revision desc limit 1) v on true
  where c.id=item and c.status='active' and a.applicant_id=auth.uid() and global_private.verified()
    and l.state in ('scheduled','departed') and l.release_ref is not null and l.contact_ref is not null
    and v.representative=l.representative and v.reviewer is not null
    and exists(select from global_private.eligible_receivers(c.owner_org) where person=l.representative)
$$;


revoke all on function public.global_receiving_contact_v2(uuid,uuid,integer,text,text,text,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.global_receiving_contact_v2(uuid,uuid,integer,text,text,text,text,text,text,text)
  to authenticated;

commit;
