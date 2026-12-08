begin;

create table global_private.executive_operating_requests (
 id uuid primary key,
 org_id uuid not null references public.organizations,
 module text not null, capability text not null,
 proposer uuid not null references public.executive_assignments(person_id),
 proof text not null check(length(proof) between 4 and 180),
 until_at timestamptz not null, submitted_at timestamptz not null default clock_timestamp(),
 review_due timestamptz not null default clock_timestamp()+interval '1 day',
 reviewer uuid references public.executive_assignments(person_id),
 reviewed_at timestamptz, decision text check(decision in ('approved','declined')),
 released_at timestamptz,
 check(proposer<>reviewer), check(until_at>submitted_at),
 check((reviewer is null)=(decision is null)), check((reviewer is null)=(reviewed_at is null)),
 check(released_at is null or coalesce(decision='approved',false))
);
create index executive_operating_scope on global_private.executive_operating_requests(proposer,org_id,module,capability,until_at)
 where decision='approved' and released_at is null;
create index executive_operating_org on global_private.executive_operating_requests(org_id,review_due) where reviewer is null;
alter table global_private.executive_operating_requests enable row level security;
revoke all on global_private.executive_operating_requests from public,anon,authenticated;

-- Documented company or resource assignments and workflow approvals continue to be enforced by their own routines.
create function global_private.executive_operating_options(target uuid)
returns table(module text, capability text, ends_at timestamptz) language sql stable security definer set search_path='' as $$
 select p.module,p.capability,least(e.ends_at,m.ends_at)
 from global_private.provision_permissions() p
 join public.entitlements e on e.org_id=target and e.module=p.module
 join public.entitlements m on m.org_id=target and m.module='M04'
 where p.capability not in ('staff.invite','staff.delegate','agreement.sign','crm.assigned','receiving.accept',
  'attendance.record','training.learn','terms.self','work.submit')
 and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
 and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
$$;

-- Active office, AAL2 session, live organization and entitlement are checked on each use.
create function global_private.executive_operating_grants(target uuid)
returns table(module text,capability text) language sql stable security definer set search_path='' as $$
 select g.module,coalesce(nullif(split_part(g.capability,':',2),''),g.capability)
 from global_private.executive_operating_requests g
 join public.organizations o on o.id=g.org_id and o.active
 join public.entitlements e on e.org_id=g.org_id and e.module=g.module
 join public.entitlements m on m.org_id=g.org_id and m.module='M04'
 where g.org_id=target and g.proposer=auth.uid() and g.decision='approved' and g.released_at is null
 and g.until_at>now() and global_private.executive()
 and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
 and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
$$;

create or replace function global_private.allowed(target uuid, domain text, capability text) returns boolean language sql stable security definer set search_path=''
as $$ select global_private.verified() and strpos(capability,':')=0 and (
 exists(select from public.memberships m join public.organizations o on o.id=m.org_id
 join public.entitlements e on e.org_id=m.org_id and e.module=domain
 join public.permission_grants p on (p.org_id,p.person_id)=(m.org_id,m.person_id)
 where m.org_id=target and m.person_id=auth.uid() and o.active and m.active and p.permission in (capability,domain||':'||capability)
 and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now()) and (p.expires_at is null or p.expires_at>now()))
 or exists(select from global_private.executive_operating_grants(target) g where g.module=domain and g.capability=allowed.capability)) $$;

create or replace function public.global_workspaces() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('executive',coalesce(global_private.executive(),false),
 'organizations',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.display_name) order by o.display_name)
 from public.organizations o where o.active and global_private.verified() and (
  exists(select from public.memberships m where m.org_id=o.id and m.person_id=auth.uid() and m.active)
  or exists(select from global_private.executive_operating_grants(o.id)))),'[]'::jsonb))
$$;

create function public.global_executive_operating_request(target uuid,attempt uuid,requested_action text,until_at timestamptz,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare domain text; prior global_private.executive_operating_requests;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or until_at is null or not isfinite(until_at)
 or until_at<=clock_timestamp() or evidence is null or length(trim(evidence)) not between 4 and 180 then raise insufficient_privilege;end if;
 select p.module into domain from global_private.executive_operating_options(target) p
 where p.capability=requested_action and (p.ends_at is null or p.ends_at>=until_at);
 if not found then raise insufficient_privilege;end if;
 insert into global_private.executive_operating_requests(id,org_id,module,capability,proposer,proof,until_at)
 values(attempt,target,domain,requested_action,auth.uid(),trim(evidence),until_at) on conflict(id) do nothing;
 if not found then
  select * into strict prior from global_private.executive_operating_requests where id=attempt;
  if (prior.org_id,prior.module,prior.capability,prior.proposer,prior.proof,prior.until_at)
    is not distinct from (target,domain,requested_action,auth.uid(),trim(evidence),until_at) then return;end if;
  raise unique_violation;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'executive.operations_requested',attempt);
end $$;

create function public.global_executive_operating_decide(target uuid,item uuid,choice text)
returns void language plpgsql security definer set search_path='' as $$
declare p global_private.executive_operating_requests;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or choice is null or choice not in ('approved','declined')
 then raise insufficient_privilege;end if;
 select * into p from global_private.executive_operating_requests where org_id=target and id=item for update;
 if not found or p.proposer=auth.uid() then raise insufficient_privilege;end if;
 if (p.reviewer,p.decision) is not distinct from (auth.uid(),choice) then return;end if;
 if p.reviewer is not null or p.review_due<=clock_timestamp() or p.until_at<=clock_timestamp() then raise insufficient_privilege;end if;
 if choice='approved' then
  if not exists(select from public.executive_assignments x join auth.users u on u.id=x.person_id
   where x.person_id=p.proposer and x.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
   or not exists(select from global_private.executive_operating_options(target) q
    where (q.module,q.capability)=(p.module,p.capability) and (q.ends_at is null or q.ends_at>=p.until_at))
  then raise insufficient_privilege;end if;
  perform pg_advisory_xact_lock(hashtextextended(p.proposer::text||target::text||p.module||p.capability,94));
  if exists(select from global_private.executive_operating_requests g where (g.org_id,g.proposer,g.module,g.capability)=(target,p.proposer,p.module,p.capability)
    and g.decision='approved' and g.released_at is null and g.until_at>clock_timestamp()) then raise unique_violation;end if;
 end if;
 update global_private.executive_operating_requests set reviewer=auth.uid(),reviewed_at=clock_timestamp(),decision=choice where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'executive.operations_'||choice,item);
end $$;

create function public.global_executive_operating_release(target uuid,item uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege;end if;
 update global_private.executive_operating_requests set released_at=clock_timestamp()
 where id=item and org_id=target and proposer=auth.uid() and decision='approved' and released_at is null;
 if not found then
  if exists(select from global_private.executive_operating_requests where id=item and org_id=target and proposer=auth.uid() and released_at is not null) then return;end if;
  raise insufficient_privilege;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'executive.operations_released',item);
end $$;

create function public.global_executive_operating_desk(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.global_provision_available(target),false) then raise insufficient_privilege;end if;
 return jsonb_build_object(
 'options',coalesce((select jsonb_agg(jsonb_build_object('module',o.module,'capability',o.capability) order by o.module,o.capability)
 from global_private.executive_operating_options(target) o),'[]'),
 'requests',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'module',g.module,'capability',g.capability,
 'office',x.office,'proof',g.proof,'until',g.until_at,'canReview',g.proposer<>auth.uid()) order by g.submitted_at)
 from global_private.executive_operating_requests g join public.executive_assignments x on x.person_id=g.proposer and x.active
 where g.org_id=target and g.reviewer is null and g.review_due>now() and g.until_at>now()
 and global_private.provision_executive(target,'M04')),'[]'),
 'granted',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'module',g.module,'capability',g.capability,'until',g.until_at)
 order by g.module,g.capability) from global_private.executive_operating_requests g
 where g.org_id=target and g.proposer=auth.uid() and g.decision='approved' and g.released_at is null and g.until_at>now()),'[]'));
end $$;

create function public.global_executive_assistant_access(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(global_private.executive() and global_private.allowed(target,'M27','assistant.use'),false)
$$;

create function public.global_executive_assistant_brief(target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare report global_private.executive_reports;
begin
 if not public.global_executive_assistant_access(target) then raise insufficient_privilege;end if;
 select * into report from global_private.executive_reports where org_id=target order by generated_at desc,id limit 1;
 if not found then return null;end if;
 insert into public.activity_log(actor,org_id,event,resource)
 values(auth.uid(),target,'assistant.read.executive_brief',report.id);
 return jsonb_build_object('id',report.id,'from',report.first_day,'until',report.last_day,
  'counts',jsonb_build_object('leads',report.metrics->'leads','successful',report.metrics->'successful',
  'resolved',report.metrics->'resolved','disputes',report.metrics->'disputes'));
end $$;

revoke all on function public.global_executive_assistant_access(uuid),public.global_executive_assistant_brief(uuid) from public,anon,authenticated;
grant execute on function public.global_executive_assistant_access(uuid),public.global_executive_assistant_brief(uuid) to authenticated;

create function public.global_executive_operations(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.global_provision_available(target),false) then raise insufficient_privilege;end if;
 return public.global_workspace_access(target)||jsonb_build_object(
 'training',public.global_training_access(target),'taskWork',public.global_employee_work_access(target),
 'assistant',public.global_assistant_access(target) or public.global_executive_assistant_access(target),'departures',public.global_flight_access(target),
 'campaigns',public.global_campaign_access(target),'delegation',public.global_delegation_access(target),
 'conversations',global_private.allowed(target,'M09','crm.intake') or global_private.allowed(target,'M09','crm.assigned'),
 'employerDemand',public.global_demand_access(target),'agreements',public.global_contract_signing_access(target),
 'requisitions',public.global_requisition_access(target),'audit',public.global_organization_audit_access(target),
 'brand',public.global_brand_access(target),'shiftRequests',public.global_shift_requests_access(target),
 'timesheets',public.global_timesheet_access(target),'terms',public.global_employment_terms_access(target),
 'payroll',public.global_payroll_access(target),'personnel',public.global_personnel_access(target),
 'staffCases',public.global_staff_case_access(target),'exit',public.global_employee_exit_access(target),
 'attendance',public.global_attendance_access(target),'unitNames',public.global_unit_name_access(target),
 'subscriptions',public.global_subscription_access(target),'tours',public.global_tour_access(target),
 'appeals',global_private.allowed(target,'M22','dispute.resolve') or global_private.allowed(target,'M20','finance.reconcile'),
 'operatingReviews',(select count(*) from global_private.executive_operating_requests g join public.executive_assignments a on a.person_id=g.proposer and a.active
   where g.org_id=target and g.reviewer is null and g.proposer<>auth.uid() and g.review_due>now() and g.until_at>now()
   and global_private.provision_executive(target,'M04')),
 'assessment',global_private.allowed(target,'M13','stage.record') or global_private.allowed(target,'M13','stage.verify'));
end $$;

create or replace function public.global_central_crm(channel_name text, source_ref text, subject_text text, consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare destination uuid; saved uuid; existing_title text;
begin
  if not global_private.verified() or consent is distinct from true then raise insufficient_privilege; end if;
  if channel_name is null or channel_name not in ('phone','web','whatsapp','facebook')
    or source_ref is null or length(trim(source_ref)) not between 4 and 100
    or subject_text is null or length(trim(subject_text)) not between 4 and 140
    then raise exception 'Invalid intake' using errcode='22023'; end if;
  if not exists (select from public.organizations o where o.active and global_private.can_route_crm(o.id))
    then raise insufficient_privilege; end if;
  -- Serialize allocation across eligible organizations; the second level uses the tenant intake allocator.
  perform pg_advisory_xact_lock(3109,1);
  select l.id,l.org_id,l.subject into saved,destination,existing_title from global_private.central_crm_routes r
    join public.crm_leads l on l.id=r.lead_id where r.channel=channel_name and r.source_reference=trim(source_ref);
  if found then
    if not global_private.can_route_crm(destination) then raise insufficient_privilege; end if;
    if existing_title<>trim(subject_text) then raise exception 'Source already used' using errcode='23505'; end if;
    return saved;
  end if;
  select m.org_id into destination from public.memberships m
    join public.crm_staff_availability a using(org_id,person_id)
    join public.permission_grants p using(org_id,person_id)
    join auth.users u on u.id=m.person_id
    where m.active and a.accepting and p.permission='crm.assigned' and (p.expires_at is null or p.expires_at>now())
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and global_private.can_route_crm(m.org_id)
    group by m.org_id
    order by (select count(*) from public.crm_leads l where l.org_id=m.org_id and l.status<>'closed')::numeric/count(*),m.org_id
    limit 1;
  if destination is null then raise exception 'No eligible team' using errcode='P0002'; end if;
  saved:=public.global_crm_intake(destination,'central-'||gen_random_uuid()::text,trim(subject_text));
  if not exists(select 1 from public.crm_leads where id=saved and assignee is not null)
    then raise exception 'Availability changed' using errcode='40001'; end if;
  insert into global_private.central_crm_routes(channel,source_reference,lead_id,routed_by)
    values(channel_name,trim(source_ref),saved,auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),destination,'crm.central_routed',saved);
  return saved;
end $$;

create or replace function public.global_central_crm_access() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.organizations o where o.active and global_private.can_route_crm(o.id))
$$;
revoke all on function global_private.executive_operating_options(uuid),global_private.executive_operating_grants(uuid) from public,anon,authenticated;
revoke all on function public.global_executive_operating_request(uuid,uuid,text,timestamptz,text),
 public.global_executive_operating_decide(uuid,uuid,text),public.global_executive_operating_release(uuid,uuid),
 public.global_executive_operating_desk(uuid),public.global_executive_operations(uuid) from public,anon,authenticated;
grant execute on function public.global_executive_operating_request(uuid,uuid,text,timestamptz,text),
 public.global_executive_operating_decide(uuid,uuid,text),public.global_executive_operating_release(uuid,uuid),
 public.global_executive_operating_desk(uuid),public.global_executive_operations(uuid) to authenticated;
commit;
