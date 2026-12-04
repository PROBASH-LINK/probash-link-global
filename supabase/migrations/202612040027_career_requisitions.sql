begin;
create table global_private.career_requisitions (
  id uuid primary key, org_id uuid not null references public.organizations,
  title text not null check(length(title) between 3 and 140), location text not null check(length(location) between 2 and 140),
  summary text not null check(length(summary) between 20 and 3000), closes_at timestamptz not null,
  requester uuid not null references auth.users, requested_at timestamptz not null default now(),
  decision text check(decision in ('publish','decline')), reviewer uuid references auth.users,
  decision_ref text check(length(decision_ref) between 4 and 180), opportunity uuid unique references public.opportunities,
  check(requester<>reviewer),check((decision is null)=(reviewer is null) and (decision is null)=(decision_ref is null)),
  check((opportunity is not null)=(decision is not distinct from 'publish'))
);
alter table global_private.career_requisitions enable row level security;
revoke all on global_private.career_requisitions from public,anon,authenticated;

create function public.global_requisition_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M21','careers.request') or global_private.allowed(target,'M21','careers.publish')
$$;
create function public.global_requisition_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare can_request boolean:=global_private.allowed(target,'M21','careers.request'); can_publish boolean:=global_private.allowed(target,'M21','careers.publish');
begin
  if not (can_request or can_publish) then raise insufficient_privilege; end if;
  return jsonb_build_object('create',can_request,'requests',coalesce((select jsonb_agg(jsonb_build_object(
    'id',r.id,'title',r.title,'location',r.location,'summary',r.summary,'closes',r.closes_at,'decision',r.decision,
    'opportunity',r.opportunity,'review',can_publish and r.requester<>auth.uid() and r.decision is null)
    order by r.requested_at desc,r.id) from global_private.career_requisitions r
    where r.org_id=target and (can_publish or r.requester=auth.uid())),'[]'::jsonb));
end $$;
create function public.global_request_vacancy(target uuid,attempt uuid,position_title text,work_location text,description text,deadline timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.career_requisitions;
begin
  if not global_private.allowed(target,'M21','careers.request') then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,27));
  select * into prior from global_private.career_requisitions where id=attempt;
  if found then
    if (prior.org_id,prior.requester,prior.title,prior.location,prior.summary,prior.closes_at)
      is not distinct from (target,auth.uid(),trim(position_title),trim(work_location),trim(description),deadline) then return; end if;
    raise exception 'Request changed' using errcode='40001';
  end if;
  if deadline is null or not isfinite(deadline) or deadline<=now() then raise exception 'Future deadline required' using errcode='22023'; end if;
  insert into global_private.career_requisitions(id,org_id,requester,title,location,summary,closes_at)
    values(attempt,target,auth.uid(),trim(position_title),trim(work_location),trim(description),deadline);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'careers.vacancy_requested',attempt);
end $$;
create function public.global_review_vacancy(target uuid,item uuid,outcome text,reference text)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.career_requisitions; listing uuid;
begin
  if not global_private.allowed(target,'M21','careers.publish') then raise insufficient_privilege; end if;
  select * into r from global_private.career_requisitions where id=item and org_id=target for update;
  if not found or r.requester=auth.uid() then raise insufficient_privilege; end if;
  if r.decision is not null then
    if (r.decision,r.reviewer,r.decision_ref) is not distinct from (outcome,auth.uid(),trim(reference)) then return; end if;
    raise exception 'Decision already recorded' using errcode='40001';
  end if;
  if outcome='publish' then
    if r.closes_at<=now() then raise exception 'Vacancy expired' using errcode='22023'; end if;
    insert into public.opportunities(org_id,kind,title,location,summary,published,closes_at)
      values(target,'careers',r.title,r.location,r.summary,true,r.closes_at) returning id into listing;
  elsif outcome is distinct from 'decline' then raise exception 'Invalid decision' using errcode='22023'; end if;
  update global_private.career_requisitions set decision=outcome,reviewer=auth.uid(),decision_ref=trim(reference),opportunity=listing where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'careers.vacancy_'||outcome,item);
end $$;
revoke all on function public.global_requisition_access(uuid),public.global_requisition_desk(uuid),
  public.global_request_vacancy(uuid,uuid,text,text,text,timestamptz),public.global_review_vacancy(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_requisition_access(uuid),public.global_requisition_desk(uuid),
  public.global_request_vacancy(uuid,uuid,text,text,text,timestamptz),public.global_review_vacancy(uuid,uuid,text,text) to authenticated;
commit;
