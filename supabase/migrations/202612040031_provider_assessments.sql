begin;
-- Registered providers and required assessment types are specific to a versioned contract stage.
create table global_private.assessment_providers (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
  workflow uuid not null, position integer not null, kind text not null check(kind in ('medical','takamol','skills')),
  provider_name text not null check(length(trim(provider_name)) between 3 and 120), active boolean not null default true, registered_at timestamptz not null default now(),
  foreign key(workflow,position) references public.country_stages(workflow_id,position)
);
create index assessment_provider_stage on global_private.assessment_providers(org_id,workflow,position);
create table global_private.assessment_visits (
  id uuid primary key, case_id uuid not null, position integer not null, provider uuid not null references global_private.assessment_providers,
  scheduled_at timestamptz not null, booking_ref text not null check(length(trim(booking_ref)) between 4 and 140),
  booked_by uuid not null references auth.users, outcome text check(outcome in ('cleared','follow_up','cancelled')),
  outcome_ref text check(length(trim(outcome_ref)) between 4 and 140), recorded_by uuid references auth.users,
  recorded_at timestamptz, created_at timestamptz not null default clock_timestamp(),
  foreign key(case_id,position) references public.case_stages(case_id,position)
);
create unique index assessment_open_visit on global_private.assessment_visits(case_id,position) where outcome is null or outcome='cleared';
alter table global_private.assessment_providers enable row level security;
alter table global_private.assessment_visits enable row level security;
revoke all on global_private.assessment_providers,global_private.assessment_visits from public,anon,authenticated;

create function public.global_assessment_book(target uuid,item uuid,step integer,site uuid,attempt uuid,scheduled timestamptz,reference text)
returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.assessment_visits;
begin
  if not global_private.allowed(target,'M13','stage.record') or scheduled is null or not isfinite(scheduled) then raise insufficient_privilege; end if;
  perform 1 from public.employment_cases c join public.case_stages s on s.case_id=c.id
    join global_private.assessment_providers p on p.org_id=c.owner_org and p.workflow=c.workflow_id and p.position=s.position
    join public.country_workflows w on w.id=p.workflow and w.approved
    where c.id=item and c.owner_org=target and c.status='active' and s.position=step and s.domain='M13'
    and s.responsible=auth.uid() and p.active and p.id=site and s.recorded_at is null
    and not exists(select 1 from public.case_stages b where b.case_id=item and b.position<step and b.verified_at is null) for update of c;
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.assessment_visits where id=attempt;
  if found then
    if (prior.case_id,prior.position,prior.provider,prior.scheduled_at,prior.booking_ref,prior.booked_by)
      is distinct from (item,step,site,scheduled,trim(reference),auth.uid()) then raise exception 'Booking changed' using errcode='40001'; end if;
    return;
  end if;
  insert into global_private.assessment_visits(id,case_id,position,provider,scheduled_at,booking_ref,booked_by)
    values(attempt,item,step,site,scheduled,trim(reference),auth.uid());
  insert into public.activity_log(org_id,actor,event,resource) values(target,auth.uid(),'assessment.booked',attempt);
end $$;

create function global_private.assessment_proof_gate() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.domain='M13' and new.evidence is not null and exists(select 1 from public.employment_cases c join global_private.assessment_providers p
    on p.org_id=c.owner_org and p.workflow=c.workflow_id and p.position=new.position where c.id=new.case_id and p.registered_at<=coalesce(old.recorded_at,now()))
    and not exists(select 1 from global_private.assessment_visits v join global_private.assessment_providers p on p.id=v.provider
      join public.employment_cases c on c.id=v.case_id and c.owner_org=p.org_id and c.workflow_id=p.workflow
      where v.case_id=new.case_id and v.position=new.position and p.position=v.position and v.outcome='cleared' and v.outcome_ref=new.evidence)
  then raise exception 'Provider clearance evidence required' using errcode='23514'; end if;
  return new;
end $$;
create trigger guard_provider_assessment before update of evidence,verified_at on public.case_stages
for each row execute function global_private.assessment_proof_gate();
create function public.global_assessment_result(target uuid,visit uuid,result text,reference text) returns void
language plpgsql security definer set search_path='' as $$
declare v global_private.assessment_visits;
begin
  if not global_private.allowed(target,'M13','stage.record') or reference is null or length(trim(reference)) not between 4 and 140 or result is null or result not in ('cleared','follow_up','cancelled') then raise insufficient_privilege; end if;
  select a.* into v from global_private.assessment_visits a join public.employment_cases c on c.id=a.case_id
    join public.case_stages s on (s.case_id,s.position)=(a.case_id,a.position)
    join global_private.assessment_providers p on p.id=a.provider and p.org_id=c.owner_org and p.workflow=c.workflow_id and p.position=s.position
    where a.id=visit and c.owner_org=target and c.status='active' and s.responsible=auth.uid() and s.domain='M13'
    and (result='cancelled' or p.active) for update of c,a;
  if not found then raise insufficient_privilege; end if;
  if v.outcome is not null then
    if (v.outcome,v.outcome_ref,v.recorded_by) is distinct from (result,trim(reference),auth.uid()) then raise exception 'Result already recorded' using errcode='40001'; end if;
    return;
  end if;
  if result<>'cancelled' and v.scheduled_at>now() then raise insufficient_privilege; end if;
  update global_private.assessment_visits set outcome=result,outcome_ref=trim(reference),recorded_by=auth.uid(),recorded_at=now() where id=visit;
  if result='cleared' then perform public.global_stage_record(target,v.case_id,v.position,trim(reference),false); end if;
  insert into public.activity_log(org_id,actor,event,resource) values(target,auth.uid(),'assessment.'||result,visit);
end $$;
create function public.global_assessment_desk(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',s.case_id,'step',s.position,'label',s.label,'verified',s.verified_at is not null,
    'book',s.responsible=auth.uid() and global_private.allowed(target,'M13','stage.record') and s.recorded_at is null
      and not exists(select 1 from public.case_stages b where b.case_id=s.case_id and b.position<s.position and b.verified_at is null)
      and (v.id is null or v.outcome in ('follow_up','cancelled')),
    'record',s.responsible=auth.uid() and global_private.allowed(target,'M13','stage.record') and v.id is not null and v.outcome is null,
    'sites',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.provider_name,'kind',p.kind) order by p.provider_name),'[]'::jsonb)
      from global_private.assessment_providers p where p.org_id=target and p.workflow=c.workflow_id and p.position=s.position and p.active),
    'visit',v.id,'site',v.provider_name,'scheduled',v.scheduled_at,'booking',v.booking_ref,'outcome',v.outcome,'reference',v.outcome_ref)
    order by s.case_id,s.position),'[]'::jsonb)
  from public.case_stages s join public.employment_cases c on c.id=s.case_id
    left join lateral(select a.*,p.provider_name from global_private.assessment_visits a join global_private.assessment_providers p on p.id=a.provider
      where a.case_id=s.case_id and a.position=s.position order by a.created_at desc,a.id desc limit 1) v on true
  where c.owner_org=target and c.status='active' and s.domain='M13' and exists(select 1 from global_private.assessment_providers p
    where p.org_id=target and p.workflow=c.workflow_id and p.position=s.position)
    and ((s.responsible=auth.uid() and global_private.allowed(target,'M13','stage.record')) or global_private.allowed(target,'M13','stage.verify'))
$$;
revoke all on function global_private.assessment_proof_gate(),public.global_assessment_book(uuid,uuid,integer,uuid,uuid,timestamptz,text),public.global_assessment_result(uuid,uuid,text,text),public.global_assessment_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_assessment_book(uuid,uuid,integer,uuid,uuid,timestamptz,text),public.global_assessment_result(uuid,uuid,text,text),public.global_assessment_desk(uuid) to authenticated;
commit;
