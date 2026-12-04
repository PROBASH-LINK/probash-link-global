begin;

create table global_private.clearance_results (
  attempt uuid primary key, case_id uuid not null, position integer not null,
  result text not null check(result in ('cleared','further_information','refused')),
  evidence text not null check(length(evidence) between 4 and 180),
  recorder uuid not null references auth.users, sequence bigint generated always as identity,
  foreign key(case_id,position) references public.case_stages(case_id,position)
);
create index clearance_history on global_private.clearance_results(case_id,position,sequence desc);
alter table global_private.clearance_results enable row level security;
revoke all on global_private.clearance_results from public,anon,authenticated;

create function public.global_clearance_result(target uuid,item uuid,step integer,attempt_id uuid,outcome text,evidence_ref text)
returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.clearance_results; stage public.case_stages;
begin
  if not global_private.allowed(target,'M15','stage.record') then raise insufficient_privilege; end if;
  perform 1 from public.employment_cases where id=item and owner_org=target and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  select * into stage from public.case_stages where case_id=item and position=step and domain='M15' and responsible=auth.uid();
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.clearance_results where attempt=attempt_id;
  if found then
    if (prior.case_id,prior.position,prior.result,prior.evidence,prior.recorder)
      is distinct from (item,step,outcome,trim(evidence_ref),auth.uid()) then raise exception 'Retry conflict' using errcode='40001'; end if;
    return;
  end if;
  if stage.recorded_at is not null or stage.verified_at is not null or exists(select 1 from public.case_stages
    where case_id=item and position<step and verified_at is null) then raise insufficient_privilege; end if;
  insert into global_private.clearance_results(attempt,case_id,position,result,evidence,recorder)
    values(attempt_id,item,step,outcome,trim(evidence_ref),auth.uid());
  if outcome='cleared' then perform public.global_stage_record(target,item,step,trim(evidence_ref),false); end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'clearance.'||outcome,item);
end $$;

create function global_private.require_clearance_evidence() returns trigger
language plpgsql security definer set search_path='' as $$
declare latest global_private.clearance_results;
begin
  if new.domain='M15' and new.evidence is not null then
    select * into latest from global_private.clearance_results where case_id=new.case_id and position=new.position order by sequence desc limit 1;
    if found and (latest.result<>'cleared' or latest.evidence<>new.evidence)
      then raise exception 'Recorded clearance is outstanding' using errcode='23514'; end if;
  end if;
  return new;
end $$;
create trigger enforce_recorded_clearance before update of evidence, verified_at on public.case_stages
  for each row execute function global_private.require_clearance_evidence();

create function public.global_clearance_desk(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',s.case_id,'step',s.position,'result',last.result,
    'canRecord',s.responsible=auth.uid() and s.recorded_at is null and s.verified_at is null
      and global_private.allowed(target,'M15','stage.record') and not exists(select 1 from public.case_stages prev
      where prev.case_id=s.case_id and prev.position<s.position and prev.verified_at is null))
    order by s.case_id,s.position),'[]'::jsonb)
  from public.case_stages s join public.employment_cases c on c.id=s.case_id and c.status='active'
    left join lateral(select r.result from global_private.clearance_results r
      where r.case_id=s.case_id and r.position=s.position order by sequence desc limit 1) last on true
  where s.owner_org=target and s.domain='M15' and ((s.responsible=auth.uid() and global_private.allowed(target,'M15','stage.record'))
    or global_private.allowed(target,'M15','stage.verify') or global_private.allowed(target,'M19','case.manage'))
$$;
revoke all on function global_private.require_clearance_evidence(), public.global_clearance_result(uuid,uuid,integer,uuid,text,text),
  public.global_clearance_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_clearance_result(uuid,uuid,integer,uuid,text,text),public.global_clearance_desk(uuid) to authenticated;
commit;
