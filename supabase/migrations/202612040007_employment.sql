begin;
create table public.country_workflows (
 id uuid primary key default gen_random_uuid(), country char(2) not null, version text not null, approved boolean not null default false,
 unique(country,version)
);
create table public.country_stages (
 workflow_id uuid references public.country_workflows, position integer check(position>0), code text not null,
 label text not null, domain text not null check(domain in ('M13','M14','M15','M16','M17','M18','M19','M20')),
 primary key(workflow_id,position),unique(workflow_id,code)
);
create table public.employment_cases (
 id uuid primary key default gen_random_uuid(), application_id uuid not null unique references public.applications,
 workflow_id uuid not null references public.country_workflows, owner_org uuid not null references public.organizations,
 status text not null default 'active' check(status in ('active','closed_successfully')), closed_at timestamptz,
 unique(id,owner_org)
);
create table public.case_stages (
 case_id uuid not null, owner_org uuid not null, position integer not null, code text not null, label text not null, domain text not null,
 responsible uuid not null, due_at timestamptz not null, evidence text check(length(evidence) between 4 and 180),
 recorded_at timestamptz, reviewed_by uuid references auth.users, verified_at timestamptz,
 primary key(case_id,position), unique(case_id,code),foreign key(case_id,owner_org) references public.employment_cases(id,owner_org),
 foreign key(owner_org,responsible) references public.memberships(org_id,person_id),check(reviewed_by<>responsible)
);
create table public.case_disputes (
 id uuid primary key default gen_random_uuid(), case_id uuid not null references public.employment_cases, raised_by uuid not null references auth.users,
 subject_person uuid references auth.users, description text not null check(length(description) between 10 and 1000),
 resolved_by uuid references auth.users, disposition text check(disposition in ('resolved_with_compensation','resolved_without_compensation')),
 resolution_ref text check(length(resolution_ref) between 4 and 180), created_at timestamptz not null default now(),
 check(resolved_by<>subject_person and resolved_by<>raised_by)
);
do $$ declare t text;begin foreach t in array array['country_workflows','country_stages','employment_cases','case_stages','case_disputes'] loop
 execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);end loop;end $$;
create function public.global_case_open(target uuid, application uuid, workflow uuid, officer uuid, first_deadline timestamptz) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
 if not global_private.allowed(target,'M19','case.manage') or not exists(select 1 from public.memberships where org_id=target and person_id=officer and active) then raise insufficient_privilege; end if;
 perform 1 from public.applications a join public.opportunities o on o.id=a.opportunity_id where a.id=application and a.org_id=target and a.status='shortlisted' and o.kind='jobs' for share of a;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.country_workflows where id=workflow and approved for share;
 if not found or first_deadline<=now() then raise exception 'Workflow or deadline unavailable'; end if;
 if (select count(*) from public.country_stages where workflow_id=workflow and code in ('employment_verified','contract_verified','financial_reconciliation'))<>3 then raise exception 'Incomplete closure workflow'; end if;
 insert into public.employment_cases(application_id,workflow_id,owner_org) values(application,workflow,target) returning id into saved;
 insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) select saved,target,position,code,label,domain,officer,first_deadline from public.country_stages where workflow_id=workflow;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'case.opened',saved);return saved;
end $$;
create function public.global_stage_record(target uuid, item uuid, step integer, evidence_ref text, verify boolean) returns void language plpgsql security definer set search_path='' as $$
declare s public.case_stages;
begin
 perform 1 from public.employment_cases where id=item and owner_org=target and status='active' for update;
 if not found then raise insufficient_privilege; end if;
 select * into s from public.case_stages where case_id=item and position=step;
 if s.case_id is null or s.verified_at is not null or exists(select 1 from public.case_stages where case_id=item and position<step and verified_at is null) then raise insufficient_privilege; end if;
 if verify then
 if not global_private.allowed(target,s.domain,'stage.verify') or auth.uid()=s.responsible or s.evidence is null then raise insufficient_privilege; end if;
 update public.case_stages set reviewed_by=auth.uid(),verified_at=now() where case_id=item and position=step;
 else
 if not global_private.allowed(target,s.domain,'stage.record') or auth.uid()<>s.responsible or s.evidence is not null or evidence_ref is null then raise insufficient_privilege; end if;
 update public.case_stages set evidence=trim(evidence_ref),recorded_at=now() where case_id=item and position=step;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'stage.'||s.code||case when verify then '.verified' else '.recorded' end,item);
end $$;
create function public.global_case_dispute(item uuid, subject uuid, detail text) returns uuid language plpgsql security definer set search_path='' as $$
declare c public.employment_cases; saved uuid;
begin
 if not global_private.verified() then raise insufficient_privilege; end if;
 select c0.* into c from public.employment_cases c0 join public.applications a on a.id=c0.application_id where c0.id=item and a.applicant_id=auth.uid() for update of c0;
 if c.id is null then raise insufficient_privilege;end if;
 if subject is not null and not exists(select 1 from public.memberships where org_id=c.owner_org and person_id=subject) then raise insufficient_privilege;end if;
 insert into public.case_disputes(case_id,raised_by,subject_person,description) values(item,auth.uid(),subject,trim(detail)) returning id into saved;
 if c.status='closed_successfully' then update public.employment_cases set status='active',closed_at=null where id=item;end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),c.owner_org,'dispute.opened',saved);return saved;
end $$;
create function public.global_resolve_dispute(target uuid, dispute uuid, outcome text, evidence_ref text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M22','dispute.resolve') then raise insufficient_privilege; end if;
 perform 1 from public.employment_cases c join public.case_disputes d on c.id=d.case_id where c.owner_org=target and d.id=dispute for update of c;
 if not found then raise insufficient_privilege; end if;
 update public.case_disputes set resolved_by=auth.uid(),disposition=outcome,resolution_ref=trim(evidence_ref) where id=dispute and resolved_by is null and raised_by<>auth.uid() and subject_person is not null and subject_person<>auth.uid() and outcome is not null and evidence_ref is not null;
 if not found then raise insufficient_privilege; end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'dispute.'||outcome,dispute);
end $$;
create function public.global_case_close(target uuid,item uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M19','case.close') then raise insufficient_privilege; end if;
 perform 1 from public.employment_cases where id=item and owner_org=target and status='active' for update;
 if not found then raise insufficient_privilege; end if;
 if exists(select 1 from public.case_disputes where case_id=item and resolved_by is null) or
 exists(select 1 from public.case_stages where case_id=item and verified_at is null) or
 (select count(*) from public.case_stages where case_id=item and code in ('employment_verified','contract_verified','financial_reconciliation') and verified_at is not null)<>3 then raise exception 'Closure evidence pending';end if;
 update public.employment_cases set status='closed_successfully',closed_at=now() where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'case.closed_successfully',item);
end $$;
revoke all on function public.global_case_open(uuid,uuid,uuid,uuid,timestamptz),public.global_stage_record(uuid,uuid,integer,text,boolean),public.global_case_dispute(uuid,uuid,text),public.global_resolve_dispute(uuid,uuid,text,text),public.global_case_close(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_case_open(uuid,uuid,uuid,uuid,timestamptz),public.global_stage_record(uuid,uuid,integer,text,boolean),public.global_case_dispute(uuid,uuid,text),public.global_resolve_dispute(uuid,uuid,text,text),public.global_case_close(uuid,uuid) to authenticated;
commit;