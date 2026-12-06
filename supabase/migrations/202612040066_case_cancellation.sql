begin;
alter table public.employment_cases drop constraint employment_cases_status_check,
  add constraint employment_cases_status_check check(status in('active','closed_successfully','closed_with_resolution','cancelled'));
create table global_private.case_cancellations (
  id uuid primary key, case_id uuid not null references public.employment_cases, maker uuid not null references auth.users,
  reason text not null check(length(reason) between 10 and 600), state text not null check(state in('requested','consented','finance_checked','cancelled','withdrawn')),
  consent_by uuid references auth.users, finance_by uuid references auth.users, closer uuid references auth.users,
  revision integer not null default 1, created_at timestamptz not null default clock_timestamp()
);
create unique index case_pending_cancellation on global_private.case_cancellations(case_id) where state<>'withdrawn';
create table global_private.cancellation_events (
  cancellation uuid references global_private.case_cancellations, revision integer, actor uuid references auth.users not null,
  operation text not null, proof text not null check(length(proof) between 4 and 180), recorded_at timestamptz not null default clock_timestamp(), primary key(cancellation,revision)
);
alter table global_private.case_cancellations enable row level security;
alter table global_private.cancellation_events enable row level security;
revoke all on global_private.case_cancellations,global_private.cancellation_events from public,anon,authenticated;
create function global_private.cancellation_finance_clear(item uuid) returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select from global_private.case_stage_receipts s join public.finance_entries e on e.id=s.entry_id
   left join public.finance_entries rev on rev.reversal_of=e.id where s.case_id=item and
   (e.reconciled_at is null or (rev.id is not null and rev.reconciled_at is null)))
$$;
create function global_private.guard_cancellation() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (new.status in('closed_successfully','closed_with_resolution') and exists(select from global_private.case_cancellations where case_id=new.id and state<>'withdrawn'))
    or (new.status='cancelled' and not exists(select from global_private.case_cancellations where case_id=new.id and state='cancelled'))
    or (old.status='cancelled' and new.status<>old.status) then raise check_violation; end if;
  return new;
end $$;
create trigger case_cancellation_closure before update of status on public.employment_cases for each row execute function global_private.guard_cancellation();
revoke all on function global_private.cancellation_finance_clear(uuid),global_private.guard_cancellation() from public,anon,authenticated;

create function public.global_case_cancel_request(target uuid,item uuid,attempt uuid,reason_text text,proof text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.employment_cases; customer uuid; prior global_private.case_cancellations;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select * into c from public.employment_cases where id=item for update;
  select applicant_id into customer from public.applications where id=c.application_id;
  if c.id is null or not((target is null and auth.uid()=customer) or (target is not null and target=c.owner_org and global_private.allowed(target,'M19','case.manage'))) then raise insufficient_privilege; end if;
  select * into prior from global_private.case_cancellations where id=attempt;
  if found then
    if (prior.case_id,prior.maker,prior.reason) is not distinct from (item,auth.uid(),trim(reason_text)) and exists(select from global_private.cancellation_events
      where cancellation=attempt and revision=1 and cancellation_events.proof=trim(global_case_cancel_request.proof)) then return; end if;
    raise unique_violation;
  end if;
  if c.status<>'active' then raise insufficient_privilege; end if;
  insert into global_private.case_cancellations(id,case_id,maker,reason,state,consent_by)
    values(attempt,item,auth.uid(),trim(reason_text),case when auth.uid()=customer then 'consented' else 'requested' end,case when auth.uid()=customer then customer end);
  insert into global_private.cancellation_events(cancellation,revision,actor,operation,proof) values(attempt,1,auth.uid(),'requested',trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),c.owner_org,'case.cancellation_requested',item);
end $$;
create function public.global_case_cancel_step(target uuid,item uuid,expected integer,operation text,proof text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.employment_cases; x global_private.case_cancellations; customer uuid; client boolean; manager boolean;
begin
  if not global_private.verified() or proof is null or length(trim(proof)) not between 4 and 180 then raise insufficient_privilege; end if;
  select s.* into c from public.employment_cases s join global_private.case_cancellations a on a.case_id=s.id where a.id=item for update of s;
  select * into x from global_private.case_cancellations where id=item for update;
  select applicant_id into customer from public.applications where id=c.application_id;
  client:=target is null and auth.uid()=customer;
  manager:=target is not null and target=c.owner_org and global_private.allowed(target,'M19','case.manage');
  if x.id is null or expected is distinct from x.revision then raise insufficient_privilege; end if;
  if operation='consent' and client and x.state='requested' then
    update global_private.case_cancellations set state='consented',consent_by=auth.uid() where id=item;
  elsif operation='withdraw' and (client or (manager and auth.uid()=x.maker)) and x.state in('requested','consented','finance_checked') then
    update global_private.case_cancellations set state='withdrawn' where id=item;
  elsif operation='finance' and x.state='consented' and target=c.owner_org and global_private.allowed(target,'M20','finance.reconcile')
    and auth.uid() not in(customer,x.maker) and global_private.cancellation_finance_clear(c.id) then
    update global_private.case_cancellations set state='finance_checked',finance_by=auth.uid() where id=item;
  elsif operation='cancel' and x.state='finance_checked' and target=c.owner_org and global_private.allowed(target,'M19','case.close')
    and auth.uid() not in(customer,x.maker,x.finance_by) and c.status='active' and global_private.cancellation_finance_clear(c.id) then
    if exists(select from public.case_disputes d left join global_private.dispute_appeals a on a.dispute_id=d.id
      where d.case_id=c.id and (d.resolved_by is null or a.state<>'final'))
      or exists(select from global_private.employment_reviews r where r.case_id=c.id and r.state in('disputed','correction','failed','remedy','accepted','settled','replacement'))
      then raise check_violation; end if;
    update global_private.case_cancellations set state='cancelled',closer=auth.uid() where id=item;
    update public.employment_cases set status='cancelled',closed_at=now() where id=c.id;
  elsif operation='note' and x.state='cancelled' and (client or manager) then null;
  else raise insufficient_privilege; end if;
  update global_private.case_cancellations set revision=expected+1 where id=item;
  insert into global_private.cancellation_events(cancellation,revision,actor,operation,proof) values(item,expected+1,auth.uid(),operation,trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),c.owner_org,'case.cancellation_'||operation,c.id);
end $$;
create function public.global_case_cancellation_desk(target uuid,item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.employment_cases; customer uuid; client boolean; manager boolean; finance boolean; can_close boolean;
begin
  select * into c from public.employment_cases where id=item;
  select applicant_id into customer from public.applications where id=c.application_id;
  client:=target is null and auth.uid()=customer;
  manager:=target is not null and target=c.owner_org and global_private.allowed(target,'M19','case.manage');
  finance:=target is not null and target=c.owner_org and global_private.allowed(target,'M20','finance.reconcile');
  can_close:=target is not null and target=c.owner_org and global_private.allowed(target,'M19','case.close');
  if c.id is null or not global_private.verified() or not(client or manager or finance or can_close) then raise insufficient_privilege; end if;
  return jsonb_build_object('caseStatus',c.status,'request',c.status='active' and (client or manager) and not exists(select from global_private.case_cancellations where case_id=item and state<>'withdrawn'),
    'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reason',x.reason,'state',x.state,'revision',x.revision,
      'consent',client and x.state='requested','withdraw',(client or (manager and x.maker=auth.uid())) and x.state in('requested','consented','finance_checked'),
      'finance',finance and x.state='consented' and auth.uid() not in(customer,x.maker),'cancel',can_close and x.state='finance_checked' and auth.uid() not in(customer,x.maker,x.finance_by),
      'note',(client or manager) and x.state='cancelled','history',(select jsonb_agg(jsonb_build_object('operation',h.operation,'proof',case when client and h.operation='finance' then 'Finance review recorded' else h.proof end,'at',h.recorded_at) order by h.revision)
        from global_private.cancellation_events h where h.cancellation=x.id)) order by x.created_at desc),'[]') from global_private.case_cancellations x where x.case_id=item));
end $$;
create function public.global_cancellation_finance_queue(target uuid) returns setof uuid language sql stable security definer set search_path='' as $$
 select c.id from global_private.case_cancellations x join public.employment_cases c on c.id=x.case_id
 join public.applications a on a.id=c.application_id and a.applicant_id<>auth.uid()
 where c.owner_org=target and x.state='consented' and x.maker<>auth.uid() and global_private.allowed(target,'M20','finance.reconcile')
$$;
revoke all on function public.global_case_cancel_request(uuid,uuid,uuid,text,text),public.global_case_cancel_step(uuid,uuid,integer,text,text),
  public.global_case_cancellation_desk(uuid,uuid),public.global_cancellation_finance_queue(uuid) from public,anon,authenticated;
grant execute on function public.global_case_cancel_request(uuid,uuid,uuid,text,text),public.global_case_cancel_step(uuid,uuid,integer,text,text),
  public.global_case_cancellation_desk(uuid,uuid),public.global_cancellation_finance_queue(uuid) to authenticated;
create or replace function public.global_appeal_step(target uuid,item uuid,expected integer,operation text,proof text,detail text default null,deadline timestamptz default null)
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
    if c.status in ('closed_successfully','closed_with_resolution') then update public.employment_cases set status='active',closed_at=null where id=c.id; end if;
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
commit;
