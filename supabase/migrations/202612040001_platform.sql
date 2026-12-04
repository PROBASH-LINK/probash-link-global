begin;
create schema if not exists global_private;
revoke all on schema global_private from public;
create table public.organizations (
 id uuid primary key default gen_random_uuid(), code text unique not null, display_name text not null,
 directory_visible boolean not null default false, active boolean not null default false
);
create table public.memberships (
 org_id uuid references public.organizations not null, person_id uuid references auth.users not null,
 designation text, active boolean not null default false, primary key(org_id,person_id)
);
create table public.entitlements (
 org_id uuid references public.organizations, module text not null, starts_at timestamptz not null,
 ends_at timestamptz, primary key(org_id,module), check(ends_at is null or ends_at>starts_at)
);
create table public.permission_grants (
 org_id uuid, person_id uuid, permission text, expires_at timestamptz,
 primary key(org_id,person_id,permission), foreign key(org_id,person_id) references public.memberships
);
create table public.opportunities (
 id uuid primary key default gen_random_uuid(), org_id uuid references public.organizations not null,
 kind text not null check(kind in ('jobs','careers')), title text not null, location text not null,
 summary text not null, published boolean not null default false, closes_at timestamptz,
 unique(org_id,id)
);
create table public.applications (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, opportunity_id uuid not null,
 applicant_id uuid references auth.users not null, statement text not null check(length(statement) between 10 and 3000),
 status text not null default 'submitted' check(status in ('submitted','under_review','shortlisted','withdrawn','rejected')),
 created_at timestamptz not null default now(), unique(opportunity_id,applicant_id),
 foreign key(org_id,opportunity_id) references public.opportunities(org_id,id)
);
create table public.service_requests (
 id uuid primary key default gen_random_uuid(), requester_id uuid references auth.users not null,
 request_key uuid not null, org_id uuid references public.organizations, service text not null
 check(service in ('recruitment','travel','ticketing','pilgrimage','digital','partnership','complaint')),
 subject text not null check(length(subject) between 4 and 140),
 detail text not null check(length(detail) between 10 and 3000), status text not null default 'received',
 created_at timestamptz not null default now(), unique(requester_id,request_key)
);
create table public.executive_assignments (
 person_id uuid primary key references auth.users, office text not null unique check(office in ('MD','DMD')), active boolean not null default false
);
create table public.governance_changes (
 id uuid primary key default gen_random_uuid(), org_id uuid references public.organizations not null,
 module text not null check(module ~ '^M(0[1-9]|1[0-9]|2[0-8])$'), valid_until timestamptz not null,
 proposer uuid references auth.users not null, reviewer uuid references auth.users,
 proposed_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '1 day',
 executed_at timestamptz, check(reviewer is null or reviewer<>proposer),check((executed_at is null)=(reviewer is null))
);
create table public.activity_log (
 id bigint generated always as identity primary key, actor uuid not null, org_id uuid references public.organizations,
 event text not null, resource uuid not null, recorded_at timestamptz not null default now()
);

create function global_private.verified() returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) $$;
create function global_private.allowed(target uuid, domain text, capability text) returns boolean language sql stable security definer set search_path=''
as $$ select global_private.verified() and exists(
 select 1 from public.memberships m join public.organizations o on o.id=m.org_id
 join public.entitlements e on e.org_id=m.org_id and e.module=domain
 join public.permission_grants p on (p.org_id,p.person_id)=(m.org_id,m.person_id)
 where m.org_id=target and m.person_id=auth.uid() and o.active and m.active and p.permission=capability
 and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now()) and (p.expires_at is null or p.expires_at>now())) $$;
create function global_private.executive() returns boolean language sql stable security definer set search_path=''
as $$ select global_private.verified() and auth.jwt()->>'aal'='aal2' and exists(select 1 from public.executive_assignments where person_id=auth.uid() and active) $$;
create function global_private.published(o public.opportunities) returns boolean language sql stable security definer set search_path=''
as $$ select o.published and (o.closes_at is null or o.closes_at>now()) and exists(select 1 from public.organizations where id=o.org_id and active and directory_visible) $$;

do $$ declare item text; begin
 foreach item in array array['organizations','memberships','entitlements','permission_grants','opportunities','applications','service_requests','executive_assignments','governance_changes','activity_log'] loop
 execute format('alter table public.%I enable row level security',item);
 execute format('revoke all on table public.%I from public, anon, authenticated',item);
 end loop;
end $$;
create policy directory on public.organizations for select using (active and directory_visible);
create policy listings on public.opportunities for select using (global_private.published(opportunities));
create policy own_application on public.applications for select to authenticated using
 (global_private.verified() and (applicant_id=auth.uid() or global_private.allowed(org_id,'M10','recruitment.review') and exists(select 1 from public.opportunities o where o.id=opportunity_id and o.kind='jobs') or global_private.allowed(org_id,'M21','careers.review') and exists(select 1 from public.opportunities o where o.id=opportunity_id and o.kind='careers')));
create policy own_request on public.service_requests for select to authenticated using (global_private.verified() and requester_id=auth.uid());
grant usage on schema global_private to anon,authenticated;
revoke all on all functions in schema global_private from public,anon,authenticated;
grant execute on function global_private.published(public.opportunities) to anon,authenticated;
grant execute on function global_private.verified(),global_private.allowed(uuid,text,text) to authenticated;
grant select on public.opportunities,public.organizations to anon,authenticated;
grant select on public.applications,public.service_requests to authenticated;

create function public.global_catalog() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('organizations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',display_name) order by display_name) from public.organizations),'[]'::jsonb),
 'listings',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'kind',o.kind,'title',o.title,'location',o.location,'summary',o.summary,'organization',g.display_name) order by o.title)
 from public.opportunities o join public.organizations g on g.id=o.org_id),'[]'::jsonb))
$$;
create function public.global_apply(listing uuid, motivation text) returns uuid language plpgsql security definer set search_path='' as $$
declare item public.opportunities; saved uuid;
begin
 if not global_private.verified() then raise insufficient_privilege; end if;
 select * into strict item from public.opportunities o where o.id=listing and global_private.published(o) for share;
 insert into public.applications(org_id,opportunity_id,applicant_id,statement) values(item.org_id,item.id,auth.uid(),trim(motivation))
 on conflict(opportunity_id,applicant_id) do nothing returning id into saved;
 if saved is null then select id into strict saved from public.applications where opportunity_id=item.id and applicant_id=auth.uid();
 else insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),item.org_id,'application.submitted',saved); end if;
 return saved;
end $$;
create function public.global_request(retry_key uuid, category text, title text, description text) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; prior public.service_requests;
begin
 if not global_private.verified() then raise insufficient_privilege; end if;
 insert into public.service_requests(requester_id,request_key,service,subject,detail) values(auth.uid(),retry_key,category,trim(title),trim(description))
 on conflict(requester_id,request_key) do nothing returning id into saved;
 if saved is null then
 select * into strict prior from public.service_requests where requester_id=auth.uid() and request_key=retry_key;
 if (prior.service,prior.subject,prior.detail) is distinct from (category,trim(title),trim(description)) then raise exception 'Request key conflict'; end if;
 return prior.id;
 end if;
 insert into public.activity_log(actor,event,resource) values(auth.uid(),'service.received',saved);
 return saved;
end $$;
create function public.global_tracking() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) from (
 select id,service as kind,subject as title,status,created_at from public.service_requests where requester_id=auth.uid()
 union all select a.id,'application',coalesce(o.title,'Application'),a.status,a.created_at from public.applications a left join public.opportunities o on o.id=a.opportunity_id where a.applicant_id=auth.uid()
 ) x $$;
create function public.global_propose(target uuid, domain text, until_date timestamptz) returns uuid language plpgsql security definer set search_path='' as $$
declare req uuid; begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
 if until_date<=now() then raise exception 'Expiry must be in future'; end if;
 insert into public.governance_changes(org_id,module,valid_until,proposer) values(target,domain,until_date,auth.uid()) returning id into req;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'entitlement.proposed',req); return req;
end $$;
create function public.global_approve(change_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare req public.governance_changes; begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
 select * into strict req from public.governance_changes where id=change_id for update;
 if req.executed_at is not null or req.expires_at<=now() or req.valid_until<=now() or auth.uid()=req.proposer
 or not exists(select 1 from public.executive_assignments e join auth.users u on u.id=e.person_id where e.active and e.person_id=req.proposer and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
 insert into public.entitlements(org_id,module,starts_at,ends_at) values(req.org_id,req.module,now(),req.valid_until)
 on conflict(org_id,module) do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at;
 update public.governance_changes set reviewer=auth.uid(),executed_at=now() where id=req.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),req.org_id,'entitlement.approved',req.id);
end $$;
revoke all on function public.global_catalog(),public.global_apply(uuid,text),public.global_request(uuid,text,text,text),public.global_tracking(),public.global_propose(uuid,text,timestamptz),public.global_approve(uuid) from public,anon,authenticated;
grant execute on function public.global_catalog() to anon,authenticated;
grant execute on function public.global_apply(uuid,text),public.global_request(uuid,text,text,text),public.global_tracking(),public.global_propose(uuid,text,timestamptz),public.global_approve(uuid) to authenticated;
commit;