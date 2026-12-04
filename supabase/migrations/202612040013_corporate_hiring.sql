begin;

create table global_private.career_hiring (
  application_id uuid primary key references public.applications(id),
  stage text not null check (stage in ('scheduled','assessed','waitlisted','not_selected','offered','accepted','declined','withdrawn','onboarded')),
  revision integer not null default 1 check (revision > 0),
  interview_at timestamptz,
  arrangements text check (length(arrangements) between 3 and 500),
  assessment text check (length(assessment) between 10 and 2000),
  assessor uuid references auth.users(id),
  offer_terms text check (length(offer_terms) between 10 and 4000),
  offer_until timestamptz,
  approver uuid references auth.users(id),
  accepted_at timestamptz,
  check (assessor is distinct from approver or approver is null)
);
create table global_private.corporate_employees (
  id uuid primary key default gen_random_uuid(),
  application_id uuid unique not null references global_private.career_hiring(application_id),
  identity_evidence_ref text not null check (length(identity_evidence_ref) between 4 and 180),
  onboarded_by uuid not null references auth.users(id),
  onboarded_at timestamptz not null default now()
);
alter table global_private.career_hiring enable row level security;
alter table global_private.corporate_employees enable row level security;
revoke all on global_private.career_hiring, global_private.corporate_employees from public, anon, authenticated;

create function public.global_hiring_access(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M21','careers.review')
      or global_private.allowed(target,'M21','careers.approve')
      or global_private.allowed(target,'M21','careers.onboard')
$$;

create or replace function public.global_workspace_access(target uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'orders',public.global_order_access(target),'cases',public.global_case_access(target),
    'finance',public.global_finance_access(target),'processing',public.global_processing_access(target),
    'crm',public.global_crm_access(target),'hiring',public.global_hiring_access(target))
$$;

create function public.global_hiring_desk(target uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
  reviewing boolean := global_private.allowed(target,'M21','careers.review');
  approving boolean := global_private.allowed(target,'M21','careers.approve');
  onboarding boolean := global_private.allowed(target,'M21','careers.onboard');
begin
  if not global_private.verified() or (target is not null and not public.global_hiring_access(target)) then
    raise insufficient_privilege;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',a.id,'title',j.title,'organization',org.display_name,'revision',coalesce(h.revision,0),
      'stage',case when h.stage='offered' and h.offer_until<=now() then 'expired' else coalesce(h.stage,'shortlisted') end,
      'interviewAt',h.interview_at,'arrangements',h.arrangements,'terms',h.offer_terms,'offerUntil',h.offer_until,
      'assessment',case when target is not null and viewer<>a.applicant_id and (reviewing or approving) then h.assessment end,
      'review',target is not null and reviewing and viewer<>a.applicant_id,
      'approve',target is not null and approving and viewer<>a.applicant_id and viewer is distinct from h.assessor,
      'onboard',target is not null and onboarding and viewer<>a.applicant_id
    ) order by a.created_at desc, a.id)
    from public.applications a join public.opportunities j on (j.org_id,j.id)=(a.org_id,a.opportunity_id)
    join public.organizations org on org.id=a.org_id
    left join global_private.career_hiring h on h.application_id=a.id
    where j.kind='careers' and a.status='shortlisted'
      and ((target is null and a.applicant_id=viewer) or (target is not null and a.org_id=target and a.applicant_id<>viewer))
  ),'[]'::jsonb);
end $$;

create function public.global_hiring_step(
  target uuid, application uuid, expected integer, operation text,
  note text default null, event_time timestamptz default null
) returns void language plpgsql security definer set search_path='' as $$
declare
  a public.applications;
  h global_private.career_hiring;
  actor uuid := auth.uid();
  detail text := nullif(trim(note),'');
  capability text;
  next_stage text;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  capability := case
    when operation in ('schedule','recommend','reject','waitlist') then 'careers.review'
    when operation='offer' then 'careers.approve'
    when operation='onboard' then 'careers.onboard'
  end;
  if target is null then
    if operation is null or operation not in ('accept','decline','withdraw') then raise insufficient_privilege; end if;
  elsif capability is null or not global_private.allowed(target,'M21',capability) then
    raise insufficient_privilege;
  end if;

  select app.* into a from public.applications app
    join public.opportunities j on (j.org_id,j.id)=(app.org_id,app.opportunity_id)
    where app.id=application and j.kind='careers' and app.status='shortlisted'
      and ((target is null and app.applicant_id=actor) or (app.org_id=target and app.applicant_id<>actor))
    for update of app;
  if a.id is null then raise insufficient_privilege; end if;
  select * into h from global_private.career_hiring where application_id=a.id;
  if expected is distinct from coalesce(h.revision,0) then raise exception 'Hiring decision changed' using errcode='40001'; end if;

  if operation='withdraw' and coalesce(h.stage,'shortlisted') in ('shortlisted','scheduled','assessed','waitlisted','offered') then
    next_stage:='withdrawn';
  elsif operation='schedule' and (h.stage is null or h.stage='scheduled') then
    if event_time is null or not isfinite(event_time) or event_time<=clock_timestamp() or detail is null then raise exception 'Invalid interview arrangements'; end if;
    next_stage:='scheduled'; h.interview_at:=event_time; h.arrangements:=detail;
  elsif operation in ('recommend','reject','waitlist') and h.stage='scheduled' and h.interview_at<=clock_timestamp() then
    if detail is null then raise exception 'Assessment required'; end if;
    next_stage:=case operation when 'recommend' then 'assessed' when 'reject' then 'not_selected' else 'waitlisted' end;
    h.assessment:=detail; h.assessor:=actor;
  elsif operation='offer' and h.stage in ('assessed','waitlisted') and h.assessor<>actor then
    if event_time is null or not isfinite(event_time) or event_time<=clock_timestamp() or detail is null then raise exception 'Offer terms and expiry required'; end if;
    next_stage:='offered'; h.offer_until:=event_time; h.offer_terms:=detail; h.approver:=actor;
  elsif operation in ('accept','decline') and h.stage='offered' and h.offer_until>clock_timestamp() then
    next_stage:=case operation when 'accept' then 'accepted' else 'declined' end;
    if operation='accept' then h.accepted_at:=clock_timestamp(); end if;
  elsif operation='onboard' and h.stage='accepted' then
    if detail is null then raise exception 'Identity verification reference required'; end if;
    insert into global_private.corporate_employees(application_id,identity_evidence_ref,onboarded_by) values(a.id,detail,actor);
    next_stage:='onboarded';
  else
    raise exception 'Hiring action unavailable' using errcode='42501';
  end if;

  insert into global_private.career_hiring(application_id,stage,interview_at,arrangements,assessment,assessor,offer_terms,offer_until,approver,accepted_at)
  values(a.id,next_stage,h.interview_at,h.arrangements,h.assessment,h.assessor,h.offer_terms,h.offer_until,h.approver,h.accepted_at)
  on conflict(application_id) do update set
    stage=excluded.stage, revision=global_private.career_hiring.revision+1, interview_at=excluded.interview_at, arrangements=excluded.arrangements,
    assessment=excluded.assessment, assessor=excluded.assessor, offer_terms=excluded.offer_terms, offer_until=excluded.offer_until,
    approver=excluded.approver, accepted_at=excluded.accepted_at;
  insert into public.activity_log(actor,org_id,event,resource) values(actor,a.org_id,'careers.'||operation,a.id);
end $$;

revoke all on function public.global_hiring_access(uuid),public.global_hiring_desk(uuid),public.global_hiring_step(uuid,uuid,integer,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.global_hiring_access(uuid),public.global_hiring_desk(uuid),public.global_hiring_step(uuid,uuid,integer,text,text,timestamptz) to authenticated;
commit;
