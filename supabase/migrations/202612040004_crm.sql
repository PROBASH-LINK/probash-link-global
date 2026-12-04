begin;
create table public.crm_staff_availability (
 org_id uuid not null, person_id uuid not null, accepting boolean not null default false,
 primary key(org_id,person_id), foreign key(org_id,person_id) references public.memberships
);
create table public.crm_leads (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 inquiry_ref text not null check(length(inquiry_ref) between 4 and 100), subject text not null check(length(subject) between 4 and 140),
 assignee uuid, created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 status text not null default 'new' check(status in ('new','contacted','qualified','closed')),
 foreign key(org_id,assignee) references public.memberships(org_id,person_id), unique(org_id,inquiry_ref)
);
create index crm_leads_assignment on public.crm_leads(org_id,assignee,status);
alter table public.crm_staff_availability enable row level security;
alter table public.crm_leads enable row level security;
revoke all on public.crm_staff_availability,public.crm_leads from public,anon,authenticated;
create function public.global_crm_availability(target uuid, accepting_work boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M09','crm.assigned') then raise insufficient_privilege; end if;
 insert into public.crm_staff_availability values(target,auth.uid(),accepting_work)
 on conflict(org_id,person_id) do update set accepting=excluded.accepting;
end $$;
create function public.global_crm_intake(target uuid, source_reference text, title text) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; agent uuid;
begin
 if not global_private.allowed(target,'M09','crm.intake') then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text, 9));
 select id into saved from public.crm_leads where org_id=target and inquiry_ref=trim(source_reference);
 if saved is not null then return saved; end if;
 select m.person_id into agent from public.memberships m join public.crm_staff_availability a using(org_id,person_id)
 join public.permission_grants p using(org_id,person_id) join auth.users u on u.id=m.person_id
 where m.org_id=target and m.active and a.accepting and p.permission='crm.assigned' and (p.expires_at is null or p.expires_at>now())
 and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 order by (select count(*) from public.crm_leads l where l.org_id=target and l.assignee=m.person_id and l.status<>'closed'),m.person_id limit 1;
 insert into public.crm_leads(org_id,inquiry_ref,subject,assignee,created_by) values(target,trim(source_reference),trim(title),agent,auth.uid()) returning id into saved;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'crm.received',saved);
 return saved;
end $$;
create function public.global_crm_queue(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=global_private.allowed(target,'M09','crm.intake'); worker boolean:=global_private.allowed(target,'M09','crm.assigned');
begin
 if not (manager or worker) then raise insufficient_privilege; end if;
 return jsonb_build_object('manager',manager,'worker',worker,'accepting',coalesce((select accepting from public.crm_staff_availability where org_id=target and person_id=auth.uid()),false),
 'leads',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'reference',l.inquiry_ref,'title',l.subject,'status',l.status,'mine',coalesce(l.assignee=auth.uid(),false),'assigned',l.assignee is not null) order by l.created_at desc)
 from public.crm_leads l where l.org_id=target and (manager or l.assignee=auth.uid())),'[]'::jsonb));
end $$;
create function public.global_crm_progress(target uuid, lead_id uuid, expected text, next_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M09','crm.assigned') then raise insufficient_privilege; end if;
 if (expected,next_status) not in (('new','contacted'),('contacted','qualified'),('contacted','closed'),('qualified','closed')) then raise exception 'Invalid lead transition'; end if;
 update public.crm_leads set status=next_status where id=lead_id and org_id=target and assignee=auth.uid() and status=expected;
 if not found then raise insufficient_privilege; end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'crm.'||next_status,lead_id);
end $$;
revoke all on function public.global_crm_availability(uuid,boolean),public.global_crm_intake(uuid,text,text),public.global_crm_queue(uuid),public.global_crm_progress(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_crm_availability(uuid,boolean),public.global_crm_intake(uuid,text,text),public.global_crm_queue(uuid),public.global_crm_progress(uuid,uuid,text,text) to authenticated;
create function public.global_crm_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select global_private.allowed(target,'M09','crm.intake') or global_private.allowed(target,'M09','crm.assigned') $$;
revoke all on function public.global_crm_access(uuid) from public,anon,authenticated;
grant execute on function public.global_crm_access(uuid) to authenticated;
commit;