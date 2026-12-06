begin;
-- A term may end while the designated processing officer still holds an original.
create function global_private.return_officer(target uuid,c public.processing_cases,a public.processing_agreements)
returns boolean language sql stable security definer set search_path='' as $$
 select global_private.verified() and c.agreement_id=a.id and a.approved and a.valid_from<=now()
   and c.source_officer<>a.designated_officer
   and not exists (select from public.organizations o where o.id in (a.source_org,a.processing_org,a.licensed_agency) and not o.active)
   and exists (
     select from public.memberships m join public.permission_grants g using(org_id,person_id)
     where m.org_id=target and m.person_id=auth.uid() and m.active and (g.expires_at is null or g.expires_at>now())
       and ((target=a.source_org and auth.uid()=c.source_officer and g.permission='processing.send')
         or (target=a.processing_org and auth.uid()=a.designated_officer and g.permission='processing.receive')))
$$;
revoke all on function global_private.return_officer(uuid,public.processing_cases,public.processing_agreements) from public,anon,authenticated;

create or replace function public.global_processing_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M14','processing.send') or global_private.allowed(target,'M14','processing.receive')
 or exists(select from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id
   where c.status in ('received','return_offered') and c.custodian=a.designated_officer and global_private.return_officer(target,c,a))
$$;

create or replace function public.global_custody_step(target uuid, case_ref uuid, next_step text, receipt_ref text) returns void language plpgsql security definer set search_path='' as $$
declare c public.processing_cases; a public.processing_agreements; next_holder uuid; authorized boolean;
begin
 select * into c from public.processing_cases where id=case_ref for update;
 select * into a from public.processing_agreements g where id=c.agreement_id for share;
 if a.id is null then raise insufficient_privilege; end if;
 if next_step in ('return_offered','returned') then
   if not global_private.return_officer(target,c,a)
      or (next_step='return_offered' and auth.uid()<>a.designated_officer)
      or (next_step='returned' and auth.uid()<>c.source_officer) then raise insufficient_privilege; end if;
   if exists(select from public.custody_history h where h.case_id=c.id and h.actor=auth.uid()
       and h.to_status=next_step and h.receipt=trim(receipt_ref)) then return; end if;
   authorized:=c.custodian=a.designated_officer and (c.status,next_step) in
     (('received','return_offered'),('return_offered','returned'));
 else
   if not global_private.current_agreement(a) then raise insufficient_privilege; end if;
   authorized:=case
 when (c.status,next_step) in (('requested','accepted'),('offered','received')) then
 target=a.processing_org and auth.uid()=a.designated_officer and global_private.allowed(target,'M14','processing.receive')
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
 'cases',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'application',c.application_id,'status',c.status,'due',c.due_at,'canReturn',c.custodian=a.designated_officer and global_private.return_officer(target,c,a),'returnOnly',not global_private.current_agreement(a) or not (case when target=a.source_org then sender else receiver end),'mine',c.custodian=auth.uid(),'source',a.source_org=target,'office',o.display_name,'officer',a.designated_officer,'licensedAgency',l.display_name,
 'history',(select jsonb_agg(jsonb_build_object('status',h.to_status,'receipt',h.receipt,'at',h.recorded_at) order by h.id) from public.custody_history h where h.case_id=c.id)) order by c.due_at)
 from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id join public.organizations o on o.id=a.processing_org join public.organizations l on l.id=a.licensed_agency
 where (sender and target=a.source_org and c.source_officer=auth.uid()) or (receiver and target=a.processing_org and a.designated_officer=auth.uid() and global_private.current_agreement(a)) or (c.status in ('received','return_offered') and c.custodian=a.designated_officer and global_private.return_officer(target,c,a))),'[]'::jsonb));
end $$;
commit;
