begin;
create table public.processing_agreements (
 id uuid primary key default gen_random_uuid(), source_org uuid not null references public.organizations,
 processing_org uuid not null references public.organizations, licensed_agency uuid not null references public.organizations,
 designated_officer uuid not null, valid_from timestamptz not null, valid_until timestamptz not null,
 approved boolean not null default false, check(source_org<>processing_org),check(valid_until>valid_from),
 foreign key(processing_org,designated_officer) references public.memberships(org_id,person_id)
);
create table public.processing_cases (
 id uuid primary key default gen_random_uuid(), application_id uuid not null references public.applications,
 agreement_id uuid not null references public.processing_agreements, source_officer uuid not null references auth.users,
 due_at timestamptz not null, status text not null default 'requested' check(status in ('requested','accepted','offered','received','return_offered','returned')),
 custodian uuid not null references auth.users, unique(application_id,agreement_id)
);
create table public.custody_history (
 id bigint generated always as identity primary key, case_id uuid not null references public.processing_cases,
 from_status text, to_status text not null, actor uuid not null references auth.users, custodian uuid not null references auth.users,
 receipt text not null check(length(receipt) between 4 and 140), recorded_at timestamptz not null default now()
);
alter table public.processing_agreements enable row level security;
alter table public.processing_cases enable row level security;
alter table public.custody_history enable row level security;
revoke all on public.processing_agreements,public.processing_cases,public.custody_history from public,anon,authenticated;
create function global_private.current_agreement(a public.processing_agreements) returns boolean language sql stable security definer set search_path='' as $$
 select a.approved and now() between a.valid_from and a.valid_until and exists(select 1 from public.organizations where id=a.licensed_agency and active)
 and exists(select 1 from public.organizations where id=a.source_org and active) and exists(select 1 from public.organizations where id=a.processing_org and active)
$$;
revoke all on function global_private.current_agreement(public.processing_agreements) from public,anon,authenticated;
create function public.global_processing_request(target uuid, application uuid, agreement uuid, deadline timestamptz, receipt_ref text) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; a public.processing_agreements;
begin
 if not global_private.allowed(target,'M14','processing.send') then raise insufficient_privilege; end if;
 select * into a from public.processing_agreements g where g.id=agreement and g.source_org=target and global_private.current_agreement(g) for share;
 if a.id is null or deadline<=now() or deadline>a.valid_until then raise insufficient_privilege; end if;
 perform 1 from public.applications p join public.opportunities o on o.id=p.opportunity_id where p.id=application and p.org_id=target and o.kind='jobs' and p.status='shortlisted' for share of p;
 if not found then raise insufficient_privilege; end if;
 insert into public.processing_cases(application_id,agreement_id,source_officer,custodian,due_at) values(application,agreement,auth.uid(),auth.uid(),deadline) returning id into saved;
 insert into public.custody_history(case_id,to_status,actor,custodian,receipt) values(saved,'requested',auth.uid(),auth.uid(),trim(receipt_ref));
 return saved;
end $$;
create unique index one_open_processing_case on public.processing_cases(application_id) where status<>'returned';
create function public.global_custody_step(target uuid, case_ref uuid, next_step text, receipt_ref text) returns void language plpgsql security definer set search_path='' as $$
declare c public.processing_cases; a public.processing_agreements; next_holder uuid; authorized boolean;
begin
 select * into c from public.processing_cases where id=case_ref for update;
 select * into a from public.processing_agreements g where id=c.agreement_id and global_private.current_agreement(g) for share;
 if a.id is null then raise insufficient_privilege; end if;
 authorized:=case
 when (c.status,next_step) in (('requested','accepted'),('offered','received'),('received','return_offered')) then
 target=a.processing_org and auth.uid()=a.designated_officer and global_private.allowed(target,'M14','processing.receive')
 when (c.status,next_step) in (('accepted','offered'),('return_offered','returned')) then
 target=a.source_org and auth.uid()=c.source_officer and global_private.allowed(target,'M14','processing.send') else false end;
 if not coalesce(authorized,false) then raise insufficient_privilege; end if;
 next_holder:=case when next_step in ('received','returned') then auth.uid() else c.custodian end;
 update public.processing_cases set status=next_step,custodian=next_holder where id=c.id;
 insert into public.custody_history(case_id,from_status,to_status,actor,custodian,receipt) values(c.id,c.status,next_step,auth.uid(),next_holder,trim(receipt_ref));
end $$;
create function public.global_processing_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare sender boolean:=global_private.allowed(target,'M14','processing.send'); receiver boolean:=global_private.allowed(target,'M14','processing.receive');
begin
 if not(sender or receiver) then raise insufficient_privilege; end if;
 return jsonb_build_object('sender',sender,
 'candidates',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',o.title)) from public.applications p join public.opportunities o on p.opportunity_id=o.id where sender and p.org_id=target and p.status='shortlisted' and o.kind='jobs'),'[]'::jsonb),
 'agreements',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',o.display_name)) from public.processing_agreements a join public.organizations o on o.id=a.processing_org where sender and a.source_org=target and global_private.current_agreement(a)),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'application',c.application_id,'status',c.status,'due',c.due_at,'mine',c.custodian=auth.uid(),'source',a.source_org=target,'office',o.display_name,'officer',a.designated_officer,'licensedAgency',l.display_name,
 'history',(select jsonb_agg(jsonb_build_object('status',h.to_status,'receipt',h.receipt,'at',h.recorded_at) order by h.id) from public.custody_history h where h.case_id=c.id)) order by c.due_at)
 from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id join public.organizations o on o.id=a.processing_org join public.organizations l on l.id=a.licensed_agency
 where (sender and target=a.source_org and c.source_officer=auth.uid()) or (receiver and target=a.processing_org and a.designated_officer=auth.uid() and global_private.current_agreement(a))),'[]'::jsonb));
end $$;
revoke all on function public.global_processing_desk(uuid),public.global_processing_request(uuid,uuid,uuid,timestamptz,text),public.global_custody_step(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_processing_desk(uuid),public.global_processing_request(uuid,uuid,uuid,timestamptz,text),public.global_custody_step(uuid,uuid,text,text) to authenticated;
create function public.global_processing_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select global_private.allowed(target,'M14','processing.send') or global_private.allowed(target,'M14','processing.receive') $$;
revoke all on function public.global_processing_access(uuid) from public,anon,authenticated;
grant execute on function public.global_processing_access(uuid) to authenticated;
commit;