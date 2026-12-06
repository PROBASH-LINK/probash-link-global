begin;
alter table public.processing_cases add column replacement_officer uuid references auth.users;
create table global_private.custody_recoveries (
  id uuid primary key, case_id uuid not null references public.processing_cases, former uuid not null references auth.users,
  replacement uuid not null references auth.users, original_holder uuid not null references auth.users, original_stage text not null,
  maker uuid not null references auth.users, evidence text not null check(length(evidence) between 10 and 180),
  expires_at timestamptz not null default(now()+interval '1 day'), approved_by uuid references auth.users,
  approval text check(length(approval) between 4 and 140), accepted_ref text check(length(accepted_ref) between 4 and 140),
  received_at timestamptz, check(former<>replacement and maker not in(former,replacement) and approved_by not in(maker,former,replacement))
);
alter table global_private.custody_recoveries enable row level security;
revoke all on global_private.custody_recoveries from public,anon,authenticated;

create function global_private.recovery_eligible(target uuid,person uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.memberships m join public.organizations o on o.id=m.org_id and o.active
   join auth.users u on u.id=m.person_id and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
   join public.permission_grants p using(org_id,person_id) where m.active and m.org_id=target and m.person_id=person and p.permission='processing.receive'
   and (p.expires_at is null or p.expires_at>now()))
$$;
revoke all on function global_private.recovery_eligible(uuid,uuid) from public,anon,authenticated;

create function public.global_custody_recover_propose(attempt uuid,item uuid,person uuid,proof text) returns void language plpgsql security definer set search_path='' as $$
declare c public.processing_cases; a public.processing_agreements; x global_private.custody_recoveries; former_id uuid;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  select * into c from public.processing_cases where id=item for update;
  select * into a from public.processing_agreements where id=c.agreement_id;
  select * into x from global_private.custody_recoveries where id=attempt;
  if found then
    if (x.maker,x.case_id,x.replacement,x.evidence) is not distinct from (auth.uid(),item,person,trim(proof)) then return; end if;
    raise unique_violation;
  end if;
  former_id:=coalesce(c.replacement_officer,a.designated_officer);
  if c.id is null or c.status='returned' or not a.approved or person in(former_id,c.source_officer,auth.uid())
    or auth.uid() in(c.source_officer,former_id) or not global_private.recovery_eligible(a.processing_org,person)
    or exists(select from global_private.custody_recoveries where case_id=item and received_at is null and expires_at>now()
      and original_stage=c.status and original_holder=c.custodian and former=former_id) then raise insufficient_privilege; end if;
  insert into global_private.custody_recoveries(id,case_id,former,replacement,original_holder,original_stage,maker,evidence)
    values(attempt,item,former_id,person,c.custodian,c.status,auth.uid(),trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),a.processing_org,'custody.replacement_proposed',attempt);
end $$;

create function public.global_custody_recover_step(item uuid,operation text,proof text) returns void language plpgsql security definer set search_path='' as $$
declare c public.processing_cases; a public.processing_agreements; x global_private.custody_recoveries; holder uuid;
begin
  if not global_private.verified() or (auth.jwt()->>'aal') is distinct from 'aal2' or operation is null or operation not in ('approve','receive')
    or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
  select s.* into c from public.processing_cases s join global_private.custody_recoveries t on t.case_id=s.id where t.id=item for update of s;
  select * into x from global_private.custody_recoveries where id=item for update;
  select * into a from public.processing_agreements where id=c.agreement_id;
  if c.id is null then raise insufficient_privilege; end if;
  if operation='approve' then
    if not coalesce(global_private.executive(),false) or auth.uid() in(x.maker,x.former,x.replacement,c.source_officer) then raise insufficient_privilege; end if;
    if x.approved_by=auth.uid() and x.approval=trim(proof) then return; end if;
  else
    if auth.uid()<>x.replacement or not global_private.recovery_eligible(a.processing_org,auth.uid()) then raise insufficient_privilege; end if;
    if x.received_at is not null and x.accepted_ref=trim(proof) then return; end if;
  end if;
  if clock_timestamp()>=x.expires_at or (x.original_stage,x.original_holder,x.former) is distinct from
    (c.status,c.custodian,coalesce(c.replacement_officer,a.designated_officer)) or not a.approved or not global_private.recovery_eligible(a.processing_org,x.replacement)
    or not exists(select from public.executive_assignments e join auth.users u on u.id=e.person_id where e.person_id=x.maker and e.active
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
  if operation='approve' then
    if x.approved_by is not null then raise insufficient_privilege; end if;
    update global_private.custody_recoveries set approved_by=auth.uid(),approval=trim(proof) where id=item;
  else
    if x.received_at is not null or not exists(select from public.executive_assignments e join auth.users u on u.id=e.person_id
      where e.person_id=x.approved_by and e.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
    holder:=case when c.custodian=x.former then x.replacement else c.custodian end;
    update public.processing_cases set replacement_officer=x.replacement,custodian=holder where id=c.id;
    update global_private.custody_recoveries set accepted_ref=trim(proof),received_at=clock_timestamp() where id=item;
    insert into public.custody_history(case_id,from_status,to_status,actor,custodian,receipt)
      values(c.id,c.status,'officer_reassigned',auth.uid(),holder,trim(proof));
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),a.processing_org,'custody.replacement_'||operation,item);
end $$;

create function public.global_custody_recovery_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare executive boolean:=coalesce(global_private.executive(),false) and target is null;
begin
  if not executive and (target is null or not global_private.verified() or not global_private.recovery_eligible(target,auth.uid())) then raise insufficient_privilege; end if;
  return jsonb_build_object('cases',case when executive then (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'office',o.display_name,
    'stage',c.status,'officer',coalesce(c.replacement_officer,a.designated_officer),'people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,
    'title',coalesce(nullif(m.designation,''),'Processing officer'))),'[]') from public.memberships m where m.org_id=a.processing_org and global_private.recovery_eligible(m.org_id,m.person_id)
      and m.person_id not in(c.source_officer,coalesce(c.replacement_officer,a.designated_officer),auth.uid())))),'[]')
    from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id join public.organizations o on o.id=a.processing_org where c.status<>'returned' and a.approved
    and auth.uid() not in(c.source_officer,coalesce(c.replacement_officer,a.designated_officer))
    and not exists(select from global_private.custody_recoveries x where x.case_id=c.id and x.received_at is null and x.expires_at>now()
      and x.original_stage=c.status and x.original_holder=c.custodian and x.former=coalesce(c.replacement_officer,a.designated_officer))) else '[]'::jsonb end,
    'records',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'caseId',c.id,'office',o.display_name,'stage',x.original_stage,
      'replacingHolder',x.original_holder=x.former,'former',x.former,'replacement',x.replacement,'evidence',x.evidence,'approval',x.approval,
      'receipt',x.accepted_ref,'expires',x.expires_at,'current',x.received_at is null and x.expires_at>now() and x.original_stage=c.status and x.original_holder=c.custodian
        and x.former=coalesce(c.replacement_officer,a.designated_officer),
      'mayApprove',executive and x.approved_by is null and auth.uid() not in(x.maker,x.replacement,x.former,c.source_officer),
      'mayReceive',target=a.processing_org and x.approved_by is not null and x.replacement=auth.uid()) order by x.expires_at desc),'[]')
      from global_private.custody_recoveries x join public.processing_cases c on c.id=x.case_id join public.processing_agreements a on a.id=c.agreement_id
      join public.organizations o on o.id=a.processing_org where executive or (target=a.processing_org and x.replacement=auth.uid() and x.approved_by is not null)));
end $$;
revoke all on function public.global_custody_recover_propose(uuid,uuid,uuid,text),public.global_custody_recover_step(uuid,text,text),public.global_custody_recovery_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_custody_recover_propose(uuid,uuid,uuid,text),public.global_custody_recover_step(uuid,text,text),public.global_custody_recovery_desk(uuid) to authenticated;

-- A term may end while the designated processing officer still holds an original.
create or replace function global_private.return_officer(target uuid,c public.processing_cases,a public.processing_agreements)
returns boolean language sql stable security definer set search_path='' as $$
 select global_private.verified() and c.agreement_id=a.id and a.approved and a.valid_from<=now()
   and c.source_officer<>coalesce(c.replacement_officer,a.designated_officer)
   and not exists (select from public.organizations o where o.id in (a.source_org,a.processing_org,a.licensed_agency) and not o.active)
   and exists (
     select from public.memberships m join public.permission_grants g using(org_id,person_id)
     where m.org_id=target and m.person_id=auth.uid() and m.active and (g.expires_at is null or g.expires_at>now())
       and ((target=a.source_org and auth.uid()=c.source_officer and g.permission='processing.send')
         or (target=a.processing_org and auth.uid()=coalesce(c.replacement_officer,a.designated_officer) and g.permission='processing.receive')))
$$;
revoke all on function global_private.return_officer(uuid,public.processing_cases,public.processing_agreements) from public,anon,authenticated;

create or replace function public.global_processing_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M14','processing.send') or global_private.allowed(target,'M14','processing.receive')
 or exists(select from global_private.custody_recoveries x join public.processing_cases c on c.id=x.case_id
     join public.processing_agreements a on a.id=c.agreement_id where a.processing_org=target and x.replacement=auth.uid()
     and x.approved_by is not null and x.received_at is null and x.expires_at>now() and global_private.recovery_eligible(target,auth.uid()))
 or exists(select from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id
   where c.status in ('received','return_offered') and c.custodian=coalesce(c.replacement_officer,a.designated_officer) and global_private.return_officer(target,c,a))
$$;

create or replace function public.global_custody_step(target uuid, case_ref uuid, next_step text, receipt_ref text) returns void language plpgsql security definer set search_path='' as $$
declare c public.processing_cases; a public.processing_agreements; next_holder uuid; authorized boolean;
begin
 select * into c from public.processing_cases where id=case_ref for update;
 select * into a from public.processing_agreements g where id=c.agreement_id for share;
 if a.id is null then raise insufficient_privilege; end if;
 if next_step in ('return_offered','returned') then
   if not global_private.return_officer(target,c,a)
      or (next_step='return_offered' and auth.uid()<>coalesce(c.replacement_officer,a.designated_officer))
      or (next_step='returned' and auth.uid()<>c.source_officer) then raise insufficient_privilege; end if;
   if exists(select from public.custody_history h where h.case_id=c.id and h.actor=auth.uid()
       and h.to_status=next_step and h.receipt=trim(receipt_ref)) then return; end if;
   authorized:=c.custodian=coalesce(c.replacement_officer,a.designated_officer) and (c.status,next_step) in
     (('received','return_offered'),('return_offered','returned'));
 else
   if not global_private.current_agreement(a) then raise insufficient_privilege; end if;
   authorized:=case
 when (c.status,next_step) in (('requested','accepted'),('offered','received')) then
 target=a.processing_org and auth.uid()=coalesce(c.replacement_officer,a.designated_officer) and global_private.allowed(target,'M14','processing.receive')
 when (c.status,next_step) = ('accepted','offered') then
 target=a.source_org and auth.uid()=c.source_officer and global_private.allowed(target,'M14','processing.send') else false end;
 end if;
 if not coalesce(authorized,false) then raise insufficient_privilege; end if;
 next_holder:=case when next_step in ('received','returned') then auth.uid() else c.custodian end;
 update public.processing_cases set status=next_step,custodian=next_holder where id=c.id;
 insert into public.custody_history(case_id,from_status,to_status,actor,custodian,receipt) values(c.id,c.status,next_step,auth.uid(),next_holder,trim(receipt_ref));
end $$;

create or replace function public.global_processing_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare sender boolean:=global_private.allowed(target,'M14','processing.send'); receiver boolean:=global_private.allowed(target,'M14','processing.receive');
begin
 if not public.global_processing_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('sender',sender,
 'candidates',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',o.title)) from public.applications p join public.opportunities o on p.opportunity_id=o.id where sender and p.org_id=target and p.status='shortlisted' and o.kind='jobs'),'[]'::jsonb),
 'agreements',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',o.display_name)) from public.processing_agreements a join public.organizations o on o.id=a.processing_org where sender and a.source_org=target and global_private.current_agreement(a)),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'application',c.application_id,'status',c.status,'due',c.due_at,'canReturn',c.custodian=coalesce(c.replacement_officer,a.designated_officer) and global_private.return_officer(target,c,a),'returnOnly',not global_private.current_agreement(a) or not (case when target=a.source_org then sender else receiver end),'mine',c.custodian=auth.uid(),'source',a.source_org=target,'office',o.display_name,'officer',coalesce(c.replacement_officer,a.designated_officer),'licensedAgency',l.display_name,
 'history',(select jsonb_agg(jsonb_build_object('status',h.to_status,'receipt',h.receipt,'at',h.recorded_at) order by h.id) from public.custody_history h where h.case_id=c.id)) order by c.due_at)
 from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id join public.organizations o on o.id=a.processing_org join public.organizations l on l.id=a.licensed_agency
 where (sender and target=a.source_org and c.source_officer=auth.uid()) or (receiver and target=a.processing_org and coalesce(c.replacement_officer,a.designated_officer)=auth.uid() and global_private.current_agreement(a)) or (c.status in ('received','return_offered') and c.custodian=coalesce(c.replacement_officer,a.designated_officer) and global_private.return_officer(target,c,a))),'[]'::jsonb));
end $$;

commit;
