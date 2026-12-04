begin;

create table global_private.post_arrival_reports (
  id uuid primary key, case_id uuid not null references public.employment_cases,
  milestone text not null check(milestone in ('arrival','employer_handover','employment_pending','joined')),
  evidence text not null check(length(evidence) between 4 and 180),
  reporter uuid not null references auth.users, reported_at timestamptz not null default now(),
  sequence bigint generated always as identity,
  decision text check(decision in ('verified','returned')), reviewer uuid references auth.users,
  review_ref text check(length(review_ref) between 4 and 180), reviewed_at timestamptz,
  check(reporter<>reviewer),
  check((decision is null)=(reviewer is null) and (reviewer is null)=(review_ref is null) and (review_ref is null)=(reviewed_at is null))
);
create unique index current_arrival_milestone on global_private.post_arrival_reports(case_id,milestone)
  where decision is null;
alter table global_private.post_arrival_reports enable row level security;
revoke all on global_private.post_arrival_reports from public,anon,authenticated;

create function global_private.can_report_milestone(item uuid,kind text) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from global_private.post_arrival_reports r where r.case_id=item and r.milestone=kind and r.decision is null)
    and not exists(select 1 from global_private.post_arrival_reports r where r.case_id=item and r.milestone=kind and r.decision='verified'
      and not exists(select 1 from global_private.post_arrival_reports later where later.case_id=item and later.sequence>r.sequence
        and later.decision is distinct from 'returned' and (kind,later.milestone) in (('joined','employment_pending'),('employment_pending','joined'))))
$$;
create function global_private.require_joining_resolution() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='closed_successfully' and exists(select 1 from global_private.post_arrival_reports r where r.case_id=new.id
    and r.milestone='employment_pending' and r.decision is distinct from 'returned' and not exists(
      select 1 from global_private.post_arrival_reports later where later.case_id=new.id and later.sequence>r.sequence
        and later.milestone='joined' and later.decision='verified'))
    then raise exception 'Reported employment pending' using errcode='23514'; end if;
  return new;
end $$;
create trigger require_joining_resolution before update of status on public.employment_cases
  for each row execute function global_private.require_joining_resolution();
revoke all on function global_private.can_report_milestone(uuid,text),global_private.require_joining_resolution() from public,anon,authenticated;

create function public.global_post_arrival(item uuid,attempt uuid,milestone_name text,evidence_ref text)
returns void language plpgsql security definer set search_path='' as $$
declare owner_org uuid; previous global_private.post_arrival_reports;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select c.owner_org into owner_org from public.employment_cases c join public.applications a on a.id=c.application_id
    where c.id=item and a.applicant_id=auth.uid() and c.status='active' for update of c;
  if not found then raise insufficient_privilege; end if;
  if not exists(select 1 from public.case_stages where case_id=item
    and domain=case when milestone_name='arrival' then 'M17' else 'M18' end)
    then raise insufficient_privilege; end if;
  select * into previous from global_private.post_arrival_reports where id=attempt;
  if found then
    if (previous.case_id,previous.milestone,previous.evidence,previous.reporter)
      is distinct from (item,milestone_name,trim(evidence_ref),auth.uid()) then raise exception 'Report conflict' using errcode='40001'; end if;
    return;
  end if;
  if not global_private.can_report_milestone(item,milestone_name) then raise exception 'Milestone already reported' using errcode='23505'; end if;
  insert into global_private.post_arrival_reports(id,case_id,milestone,evidence,reporter) values(attempt,item,milestone_name,trim(evidence_ref),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),owner_org,'post_arrival.'||milestone_name,attempt);
end $$;

create function public.global_review_arrival(target uuid,report_id uuid,outcome text,evidence_ref text)
returns void language plpgsql security definer set search_path='' as $$
declare report global_private.post_arrival_reports;
begin
  select r.* into report from global_private.post_arrival_reports r join public.employment_cases c on c.id=r.case_id
    where r.id=report_id and c.owner_org=target and c.status='active' for update of c,r;
  if not found or report.reporter=auth.uid() or not global_private.allowed(target,
    case when report.milestone='arrival' then 'M17' else 'M18' end,'stage.verify') then raise insufficient_privilege; end if;
  if report.decision is not null then
    if report.decision=outcome and report.reviewer=auth.uid() and report.review_ref=trim(evidence_ref) then return; end if;
    raise exception 'Report already reviewed' using errcode='40001';
  end if;
  update global_private.post_arrival_reports set decision=outcome,review_ref=trim(evidence_ref),reviewer=auth.uid(),reviewed_at=now() where id=report_id;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'post_arrival.'||outcome,report_id);
end $$;

create function public.global_arrival_reports(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'item',r.case_id,'milestone',r.milestone,'evidence',r.evidence,
    'decision',r.decision,'reviewRef',r.review_ref,'canReview',target is not null and c.status='active' and r.decision is null and r.reporter<>auth.uid())
    order by r.reported_at desc,r.id),'[]'::jsonb)
  from global_private.post_arrival_reports r join public.employment_cases c on c.id=r.case_id join public.applications a on a.id=c.application_id
  where global_private.verified() and ((target is null and a.applicant_id=auth.uid()) or
    (target=c.owner_org and global_private.allowed(target,case when r.milestone='arrival' then 'M17' else 'M18' end,'stage.verify')))
$$;

create function public.global_my_arrival_options() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',c.id,'milestone',k.name) order by c.id,k.name),'[]'::jsonb)
  from public.employment_cases c join public.applications a on a.id=c.application_id
  cross join (values('arrival','M17'),('employer_handover','M18'),('employment_pending','M18'),('joined','M18')) k(name,domain)
  where c.status='active' and a.applicant_id=auth.uid() and global_private.verified()
    and exists(select 1 from public.case_stages s where s.case_id=c.id and s.domain=k.domain)
    and global_private.can_report_milestone(c.id,k.name)
$$;
revoke all on function public.global_post_arrival(uuid,uuid,text,text),public.global_review_arrival(uuid,uuid,text,text),
  public.global_arrival_reports(uuid),public.global_my_arrival_options() from public,anon,authenticated;
grant execute on function public.global_post_arrival(uuid,uuid,text,text),public.global_review_arrival(uuid,uuid,text,text),
  public.global_arrival_reports(uuid),public.global_my_arrival_options() to authenticated;
commit;
