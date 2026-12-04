begin;
create table global_private.dispute_appeals (
  dispute_id uuid primary key references public.case_disputes,
  reason text not null, submission_ref text not null,
  state text not null check(state in ('submitted','review','escalated','correction','finance','ready','final')),
  reviewer uuid references auth.users, due_at timestamptz,
  decision text check(decision in ('uphold','correct','compensation','refund')),
  decision_ref text, correction_ref text, finance_ref text, financier uuid references auth.users,
  final_ref text, previous_case_status text not null, revision integer not null default 1
);
create table global_private.dispute_appeal_events (
  dispute_id uuid references global_private.dispute_appeals, revision integer not null,
  actor uuid not null references auth.users, operation text not null, evidence text not null,
  at timestamptz not null default now(), primary key(dispute_id,revision)
);
alter table global_private.dispute_appeals enable row level security;
alter table global_private.dispute_appeal_events enable row level security;
revoke all on global_private.dispute_appeals,global_private.dispute_appeal_events from public,anon,authenticated;

create function global_private.guard_open_appeal() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('closed_successfully','closed_with_resolution') and exists (
    select 1 from public.case_disputes d left join global_private.dispute_appeals a on a.dispute_id=d.id
    where d.case_id=new.id and (d.resolved_by is null or a.state<>'final')
  ) then raise exception 'Complaint or appeal pending' using errcode='23514'; end if;
  return new;
end $$;
create trigger check_open_appeal before update of status on public.employment_cases for each row execute function global_private.guard_open_appeal();

create function public.global_appeals(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with visible as (
   select d.*,c.owner_org,a.state,a.revision,a.reason,a.submission_ref,a.reviewer,a.due_at,a.decision,a.decision_ref,a.correction_ref,a.finance_ref,a.final_ref,
     target is null and d.raised_by=auth.uid() as mine,
     global_private.allowed(c.owner_org,'M22','dispute.resolve') and auth.uid()<>d.resolved_by and auth.uid()<>d.raised_by and auth.uid() is distinct from d.subject_person as independent,
     global_private.allowed(c.owner_org,'M20','finance.reconcile') and auth.uid()<>d.resolved_by and auth.uid()<>d.raised_by and auth.uid() is distinct from d.subject_person and auth.uid() is distinct from a.reviewer as finance
   from public.case_disputes d join public.employment_cases c on c.id=d.case_id
   left join global_private.dispute_appeals a on a.dispute_id=d.id
   where global_private.verified() and d.resolved_by is not null and ((target is null and d.raised_by=auth.uid()) or target=c.owner_org)
 ), permitted as (
   select *,not mine and not independent as finance_only from visible
   where mine or (target=owner_org and ((independent and state is not null) or (finance and state='finance')))
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'original',case when not finance_only then disposition end,
   'originalRef',case when not finance_only then resolution_ref end,'reason',case when not finance_only then reason end,
   'submissionRef',case when not finance_only then submission_ref end,'state',coalesce(state,'eligible'),'revision',coalesce(revision,0),
   'due',due_at,'overdue',state='review' and due_at<=now(),'decision',decision,'decisionRef',decision_ref,
   'correctionRef',correction_ref,'financeRef',finance_ref,'finalRef',final_ref,
   'history',case when not finance_only then (select coalesce(jsonb_agg(jsonb_build_object('operation',e.operation,'at',e.at,'evidence',e.evidence) order by e.revision),'[]'::jsonb) from global_private.dispute_appeal_events e where e.dispute_id=id) end,
   'actions',array_remove(array[
     case when mine and state is null then 'submit' end,
     case when independent and not mine and (state='submitted' or (state='escalated' and reviewer<>auth.uid())) then 'claim' end,
     case when (mine or independent) and state='review' and due_at<=now() then 'escalate' end,
     case when independent and reviewer=auth.uid() and state='review' and due_at>now() then 'decide' end,
     case when independent and reviewer=auth.uid() and state='correction' then 'correct' end,
     case when finance and state='finance' then 'finance' end,
     case when independent and reviewer=auth.uid() and state='ready' then 'finalize' end
   ],null)) order by due_at nulls first,id),'[]'::jsonb) from permitted
$$;

create function public.global_appeal_step(target uuid,item uuid,expected integer,operation text,proof text,detail text default null,deadline timestamptz default null)
returns void language plpgsql security definer set search_path='' as $$
declare d public.case_disputes; c public.employment_cases; a global_private.dispute_appeals; mine boolean; independent boolean;
begin
  select c0.* into c from public.employment_cases c0 join public.case_disputes d0 on d0.case_id=c0.id
    where d0.id=item and global_private.verified() and ((target is null and d0.raised_by=auth.uid()) or
      (target=c0.owner_org and (global_private.allowed(target,'M22','dispute.resolve') or global_private.allowed(target,'M20','finance.reconcile')))) for update of c0;
  if not found then raise insufficient_privilege; end if;
  select * into d from public.case_disputes where id=item and resolved_by is not null;
  if not found then raise insufficient_privilege; end if;
  select * into a from global_private.dispute_appeals where dispute_id=item;
  mine:=target is null and auth.uid()=d.raised_by;
  independent:=target=c.owner_org and global_private.allowed(target,'M22','dispute.resolve') and auth.uid()<>d.raised_by and auth.uid()<>d.resolved_by and auth.uid() is distinct from d.subject_person;
  if expected is distinct from coalesce(a.revision,0) then raise exception 'Appeal changed' using errcode='40001'; end if;
  if proof is null or length(trim(proof)) not between 4 and 180 then raise exception 'Evidence required' using errcode='22023'; end if;
  if operation='submit' and mine and a.dispute_id is null then
    if detail is null or length(trim(detail)) not between 10 and 1000 then raise exception 'Appeal reason required' using errcode='22023'; end if;
    insert into global_private.dispute_appeals(dispute_id,reason,submission_ref,state,previous_case_status) values(item,trim(detail),trim(proof),'submitted',c.status);
    if c.status<>'active' then update public.employment_cases set status='active',closed_at=null where id=c.id; end if;
  elsif operation='claim' and independent and (a.state='submitted' or (a.state='escalated' and a.reviewer<>auth.uid())) then
    if deadline is null or not isfinite(deadline) or deadline<=now() then raise exception 'Future review deadline required' using errcode='22023'; end if;
    update global_private.dispute_appeals set state='review',reviewer=auth.uid(),due_at=deadline where dispute_id=item;
  elsif operation='escalate' and (mine or independent) and a.state='review' and a.due_at<=now() then
    update global_private.dispute_appeals set state='escalated' where dispute_id=item;
  elsif operation='decide' and independent and a.reviewer=auth.uid() and a.state='review' and now()<a.due_at and detail in ('uphold','correct','compensation','refund') then
    update global_private.dispute_appeals set decision=detail,decision_ref=trim(proof),state=case when detail='uphold' then 'ready' else 'correction' end where dispute_id=item;
  elsif operation='correct' and independent and a.reviewer=auth.uid() and a.state='correction' then
    update global_private.dispute_appeals set correction_ref=trim(proof),state=case when decision in ('compensation','refund') then 'finance' else 'ready' end where dispute_id=item;
  elsif operation='finance' and target=c.owner_org and global_private.allowed(target,'M20','finance.reconcile') and a.state='finance'
    and auth.uid()<>a.reviewer and auth.uid()<>d.resolved_by and auth.uid()<>d.raised_by and auth.uid() is distinct from d.subject_person then
    update global_private.dispute_appeals set finance_ref=trim(proof),financier=auth.uid(),state='ready' where dispute_id=item;
  elsif operation='finalize' and independent and a.reviewer=auth.uid() and a.state='ready' then
    update global_private.dispute_appeals set final_ref=trim(proof),state='final' where dispute_id=item;
  else raise insufficient_privilege; end if;
  update global_private.dispute_appeals set revision=expected+1 where dispute_id=item;
  insert into global_private.dispute_appeal_events values(item,expected+1,auth.uid(),operation,trim(proof),now());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),c.owner_org,'appeal.'||operation,item);
end $$;
revoke all on function global_private.guard_open_appeal(), public.global_appeals(uuid),public.global_appeal_step(uuid,uuid,integer,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.global_appeals(uuid),public.global_appeal_step(uuid,uuid,integer,text,text,text,timestamptz) to authenticated;
create function global_private.reopen_exception_dispute() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.employment_cases set status='active',closed_at=null where id=new.case_id and status='closed_with_resolution';
  return new;
end $$;
create trigger reopen_exception_dispute after insert on public.case_disputes for each row execute function global_private.reopen_exception_dispute();
create function public.global_case_finish(target uuid,item uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not global_private.allowed(target,'M19','case.close') then raise insufficient_privilege; end if;
  perform 1 from public.employment_cases where id=item and owner_org=target and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select 1 from global_private.employment_reviews where case_id=item and state='resolved' and employment_outcome='failed') then
    update public.employment_cases set status='closed_with_resolution',closed_at=now() where id=item;
    insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'case.resolution_reconfirmed',item);
  else perform public.global_case_close(target,item); end if;
end $$;
revoke all on function global_private.reopen_exception_dispute(),public.global_case_finish(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_case_finish(uuid,uuid) to authenticated;
commit;
