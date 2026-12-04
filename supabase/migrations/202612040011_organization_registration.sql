begin;
create table public.organization_registrations (
 id uuid primary key default gen_random_uuid(), applicant uuid not null references auth.users,
 retry_key uuid not null, country char(2) not null check(country ~ '^[A-Z]{2}$'), legal_name text not null check(length(legal_name) between 3 and 160),
 licence text not null check(length(licence) between 3 and 80), submitted_at timestamptz not null default now(),
 status text not null default 'submitted' check(status in('submitted','verified','declined')), reviewer uuid references auth.users,
 decision_ref text check(length(decision_ref) between 4 and 180), decision_at timestamptz, org_id uuid unique references public.organizations,
 unique(applicant,retry_key),check(reviewer<>applicant),check((status='submitted')=(reviewer is null)),
 check((status='verified')=(org_id is not null))
);
create unique index organization_verified_licence on public.organization_registrations(country,upper(licence)) where status='verified';
alter table public.organization_registrations enable row level security;
revoke all on public.organization_registrations from public,anon,authenticated;
create function public.global_org_submit(attempt uuid, nation text, legal text, licence_ref text) returns uuid language plpgsql security definer set search_path='' as $$
declare existing public.organization_registrations; saved uuid;
begin
 if not global_private.verified() then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||attempt::text,3));
 select * into existing from public.organization_registrations where applicant=auth.uid() and retry_key=attempt;
 if existing.id is not null then
 if (existing.country,existing.legal_name,existing.licence) is distinct from (upper(trim(nation)),trim(legal),upper(trim(licence_ref))) then raise exception 'Retry conflict';end if;return existing.id;end if;
 if nation !~ '^[A-Za-z]{2}$' then raise exception 'Invalid country';end if;
 insert into public.organization_registrations(applicant,retry_key,country,legal_name,licence) values(auth.uid(),attempt,upper(nation),trim(legal),upper(trim(licence_ref))) returning id into saved;
 insert into public.activity_log(actor,event,resource) values(auth.uid(),'organization.submitted',saved);return saved;
end $$;
create function public.global_org_decide(application uuid, decision text, evidence_ref text) returns void language plpgsql security definer set search_path='' as $$
declare r public.organization_registrations; org uuid;
begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege;end if;
 select * into r from public.organization_registrations where id=application for update;
 if r.id is null or r.applicant=auth.uid() or r.status<>'submitted' or decision not in('verified','declined') or evidence_ref is null then raise insufficient_privilege;end if;
 if decision='verified' then
 insert into public.organizations(code,display_name) values('registration-'||r.id,r.legal_name) returning id into org;
 end if;
 update public.organization_registrations set status=decision,reviewer=auth.uid(),decision_ref=trim(evidence_ref),decision_at=now(),org_id=org where id=r.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),org,'organization.'||decision,r.id);
end $$;
create function public.global_org_registry() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('reviewer',coalesce(global_private.executive(),false),'rows',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'legal',r.legal_name,'country',r.country,'licence',r.licence,'status',r.status,'mine',r.applicant=auth.uid()) order by r.submitted_at desc) from public.organization_registrations r
 where global_private.verified() and (r.applicant=auth.uid() or (global_private.executive() and r.status='submitted'))),'[]'::jsonb)) $$;
revoke all on function public.global_org_submit(uuid,text,text,text),public.global_org_decide(uuid,text,text),public.global_org_registry() from public,anon,authenticated;
grant execute on function public.global_org_submit(uuid,text,text,text),public.global_org_decide(uuid,text,text),public.global_org_registry() to authenticated;
commit;