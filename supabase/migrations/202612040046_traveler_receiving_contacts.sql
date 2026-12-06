begin;
create table global_private.receiving_contacts (
  leg uuid not null references global_private.flight_legs, revision integer not null check(revision>0),
  representative uuid not null references auth.users, label text not null check(length(trim(label)) between 2 and 100),
  business_phone text not null check(business_phone ~ '^[+][1-9][0-9]{6,14}$'),
  submitted_at timestamptz not null default clock_timestamp(), reviewer uuid references auth.users,
  verified_at timestamptz, evidence text check(length(trim(evidence)) between 4 and 140),
  primary key(leg,revision),check(reviewer<>representative),
  check((reviewer is null)=(verified_at is null)),check((reviewer is null)=(evidence is null))
);
alter table global_private.receiving_contacts enable row level security;
revoke all on global_private.receiving_contacts from public,anon,authenticated;

create function public.global_receiving_contact(target uuid, flight_id uuid, expected integer, operation text,
  contact_name text, phone text, proof text) returns void language plpgsql security definer set search_path='' as $$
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
      and expected in (latest.revision,latest.revision-1) then return; end if;
    if expected is distinct from coalesce(latest.revision,0) then raise serialization_failure; end if;
    insert into global_private.receiving_contacts(leg,revision,representative,label,business_phone)
      values(f.id,expected+1,auth.uid(),trim(contact_name),trim(phone));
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

create function public.global_flight_contact_desk(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(x || jsonb_build_object('cardRevision',coalesce(v.revision,0),
    'cardName',case when (x->>'mine')::boolean or rights.verifier then v.label end,
    'cardPhone',case when (x->>'mine')::boolean or rights.verifier then v.business_phone end,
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

create function public.global_my_receiving_contacts(item uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('flight',l.flight,'destination',l.destination,'name',v.label,'phone',v.business_phone)
    order by l.depart_at,l.id),'[]')
  from public.employment_cases c join public.applications a on a.id=c.application_id and a.org_id=c.owner_org
  join global_private.flight_legs l on l.case_id=c.id
  join lateral (select * from global_private.receiving_contacts where leg=l.id order by revision desc limit 1) v on true
  where c.id=item and c.status='active' and a.applicant_id=auth.uid() and global_private.verified()
    and l.state in ('scheduled','departed') and l.release_ref is not null and l.contact_ref is not null
    and v.representative=l.representative and v.reviewer is not null
    and exists(select from global_private.eligible_receivers(c.owner_org) where person=l.representative)
$$;

create function global_private.require_verified_receiving_contact() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.employment_cases c join global_private.departure_rules r
    on (r.org_id,r.workflow)=(c.owner_org,c.workflow_id) where c.id=new.case_id and r.position=new.position and r.receiver_required)
    and not exists(select from (
      select * from global_private.receiving_contacts where leg=new.id order by revision desc limit 1
    ) v join public.employment_cases c on c.id=new.case_id
      where v.representative=new.representative and v.reviewer is not null
      and exists(select from global_private.eligible_receivers(c.owner_org) where person=new.representative))
    then raise exception 'Verify the assigned receiving contact before departure release' using errcode='23514'; end if;
  return new;
end $$;
create trigger global_require_receiving_contact before update of release_ref,state on global_private.flight_legs
  for each row when ((old.release_ref is null and new.release_ref is not null) or (old.state='scheduled' and new.state='departed'))
  execute function global_private.require_verified_receiving_contact();
revoke all on function global_private.require_verified_receiving_contact(),public.global_my_receiving_contacts(uuid),
  public.global_flight_contact_desk(uuid),public.global_receiving_contact(uuid,uuid,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.global_my_receiving_contacts(uuid),public.global_flight_contact_desk(uuid),
  public.global_receiving_contact(uuid,uuid,integer,text,text,text,text) to authenticated;
commit;
