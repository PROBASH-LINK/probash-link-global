begin;
create table global_private.employment_reviews (
  case_id uuid primary key references public.employment_cases, revision integer not null default 0,
  state text not null check(state in ('contract','approved','reported','acknowledged','disputed','correction','verified','failed','remedy','accepted','settled','replacement','resolved')),
  terms jsonb not null, contract_ref text not null, author uuid not null references auth.users, approver uuid references auth.users,
  actual jsonb, actual_permits jsonb, joined boolean, employer_ref text, representative_ref text, recorder uuid references auth.users,
  client_ref text, review_ref text, differences text[] not null default '{}',
  employment_outcome text not null default 'pending' check(employment_outcome in ('pending','verified','failed')),
  remedy text check(remedy in ('replacement','compensation','refund','alternative')), remedy_ref text,
  proposer uuid references auth.users, acceptance_ref text, finance_ref text, financier uuid references auth.users,
  resolution_ref text, resolver uuid references auth.users
);
create table global_private.employment_review_history (
  case_id uuid references public.employment_cases, revision integer not null, actor uuid not null references auth.users,
  operation text not null, snapshot jsonb not null, created_at timestamptz not null default now(),
  primary key(case_id,revision)
);
alter table global_private.employment_reviews enable row level security;
alter table global_private.employment_review_history enable row level security;
revoke all on global_private.employment_reviews,global_private.employment_review_history from public,anon,authenticated;

create function global_private.employment_fields() returns text[] language sql immutable set search_path='' as $$
  select array['employer','location','joining_date','profession','salary','currency','pay_period','weekly_hours','overtime','food','accommodation','transport','insurance','other_benefits','iqama','work_authorization']::text[]
$$;
create function global_private.valid_employment_terms(v jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare k text;
begin
  if v is null or jsonb_typeof(v)<>'object' or (v-global_private.employment_fields())<>'{}'::jsonb then return false; end if;
  foreach k in array global_private.employment_fields() loop
    if jsonb_typeof(v->k) is distinct from 'string' or length(trim(v->>k)) not between 1 and 240 then return false; end if;
  end loop;
  return v->>'iqama' in ('required','not_applicable') and v->>'work_authorization' in ('required','not_applicable') and v->>'currency' ~ '^[A-Z]{3}$' and v->>'salary' ~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
    and v->>'weekly_hours' ~ '^([0-9]{1,3})([.][0-9]{1,2})?$' and (v->>'weekly_hours')::numeric between 0 and 168
    and v->>'pay_period' in ('hour','day','week','month','year') and (v->>'joining_date'='pending' or
      (v->>'joining_date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and to_char((v->>'joining_date')::date,'YYYY-MM-DD')=v->>'joining_date'));
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then return false;
end $$;
create function global_private.employment_differences(a jsonb,b jsonb) returns text[] language sql immutable set search_path='' as $$
  select coalesce(array_agg(k order by n),'{}') from unnest(global_private.employment_fields()) with ordinality f(k,n)
    where case when k in ('salary','weekly_hours') then (a->>k)::numeric<>(b->>k)::numeric
      else trim(a->>k) is distinct from trim(b->>k) end
$$;
create function global_private.permit_checks_valid(terms jsonb,checks jsonb,require_current boolean) returns boolean
language plpgsql stable set search_path='' as $$
declare k text; v jsonb; expiry date;
begin
  if jsonb_typeof(checks) is distinct from 'object' or checks-array['iqama','work_authorization']<>'{}'::jsonb then return false; end if;
  foreach k in array array['iqama','work_authorization'] loop
    v:=checks->k;
    if jsonb_typeof(v) is distinct from 'object' or v-array['status','reference','expires']<>'{}'::jsonb
      or jsonb_typeof(v->'status') is distinct from 'string' or v->>'status' not in ('verified','pending','not_applicable')
      or jsonb_typeof(v->'reference') is distinct from 'string' or length(trim(v->>'reference')) not between 4 and 180 then return false; end if;
    expiry:=null;
    if v->>'expires' is not null then
      if not (v->>'expires' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then return false; end if;
      expiry:=(v->>'expires')::date;
    end if;
    if require_current and ((terms->>k='required' and (v->>'status'<>'verified' or expiry<current_date))
      or (terms->>k='not_applicable' and v->>'status'<>'not_applicable')) then return false; end if;
  end loop;
  return true;
exception when invalid_datetime_format or datetime_field_overflow then return false;
end $$;

create function global_private.employment_action(state text,op text,worker boolean,checker boolean,owner_client boolean,
  finance boolean,closer boolean,r global_private.employment_reviews) returns boolean language sql stable set search_path='' as $$
  select coalesce(case op
    when 'contract' then state in ('new','replacement') and worker
    when 'approve' then state='contract' and checker and auth.uid()<>r.author
    when 'report' then state in ('approved','correction') and worker
    when 'acknowledge' then state='reported' and owner_client
    when 'dispute' then state='reported' and owner_client
    when 'verify' then state='acknowledged' and checker and auth.uid()<>r.recorder and r.joined and cardinality(r.differences)=0 and global_private.permit_checks_valid(r.terms,r.actual_permits,true)
    when 'correct' then state in ('acknowledged','disputed','verified') and checker and auth.uid()<>r.recorder
    when 'fail' then state in ('acknowledged','disputed') and checker and auth.uid()<>r.recorder
    when 'propose' then state='failed' and worker
    when 'accept' then state='remedy' and owner_client
    when 'decline' then state='remedy' and owner_client
    when 'settle' then state='accepted' and r.remedy in ('compensation','refund') and finance and auth.uid()<>r.proposer
    when 'resolve' then closer and auth.uid()<>r.proposer and auth.uid() is distinct from r.financier and
       ((state='accepted' and r.remedy in ('replacement','alternative')) or (state='settled' and r.remedy in ('compensation','refund')))
    else false end,false)
$$;
-- An approved exceptional closure is distinct from a successfully verified placement.
alter table public.employment_cases drop constraint employment_cases_status_check,
  add constraint employment_cases_status_check check(status in ('active','closed_successfully','closed_with_resolution'));
create function global_private.guard_employment_outcome() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='closed_successfully' and exists(select 1 from public.case_stages s where s.case_id=new.id and s.domain='M18')
    and not exists(select 1 from global_private.employment_reviews r where r.case_id=new.id and r.state='verified' and r.employment_outcome='verified' and global_private.permit_checks_valid(r.terms,r.actual_permits,true))
    then raise exception 'Employment verification pending' using errcode='23514'; end if;
  if new.status='closed_with_resolution' and (not exists(select 1 from global_private.employment_reviews r where r.case_id=new.id and r.state='resolved' and r.employment_outcome='failed')
    or exists(select 1 from public.case_disputes where case_id=new.id and resolved_by is null)
    or not exists(select 1 from public.case_stages where case_id=new.id and code='financial_reconciliation' and verified_at is not null))
    then raise exception 'Resolution evidence pending' using errcode='23514'; end if;
  return new;
end $$;
create trigger guard_employment_outcome before update of status on public.employment_cases for each row execute function global_private.guard_employment_outcome();

create function public.global_employment_review(item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.employment_cases; r global_private.employment_reviews; person uuid; owner_client boolean; worker boolean;
  checker boolean; finance boolean; closer boolean; available text[];
begin
  select * into c from public.employment_cases where id=item;
  if not found or not global_private.verified() or not exists(select 1 from public.case_stages where case_id=item and domain='M18') then raise insufficient_privilege; end if;
  select applicant_id into person from public.applications where id=c.application_id;
  owner_client:=person=auth.uid();
  worker:=not owner_client and global_private.allowed(c.owner_org,'M18','stage.record') and exists(select 1 from public.case_stages where case_id=item and domain='M18' and responsible=auth.uid());
  checker:=not owner_client and global_private.allowed(c.owner_org,'M18','stage.verify');
  closer:=not owner_client and global_private.allowed(c.owner_org,'M19','case.close');
  finance:=not owner_client and global_private.allowed(c.owner_org,'M20','finance.reconcile');
  select * into r from global_private.employment_reviews where case_id=item;
  if (worker or checker or owner_client or closer or (finance and r.remedy in ('compensation','refund') and r.state in ('accepted','settled'))) is not true then raise insufficient_privilege; end if;
  select coalesce(array_agg(op),'{}') into available from unnest(array['contract','approve','report','acknowledge','dispute','verify','correct','fail','propose','accept','decline','settle','resolve']) op
    where c.status='active' and global_private.employment_action(coalesce(r.state,'new'),op,worker,checker,owner_client,finance,closer,r);
  if finance and not (worker or checker or owner_client or closer) then
    return jsonb_build_object('state',r.state,'revision',r.revision,'actions',available,'caseStatus',c.status,'employment',r.employment_outcome,'remedy',r.remedy,'remedyRef',r.remedy_ref,'acceptanceRef',r.acceptance_ref,'financeRef',r.finance_ref);
  end if;
  return jsonb_build_object('state',coalesce(r.state,'new'),'revision',coalesce(r.revision,0),'actions',available,'caseStatus',c.status,
    'terms',case when worker or checker or owner_client or closer then r.terms end,'actual',case when worker or checker or owner_client or closer then r.actual end,
    'permits',r.actual_permits,'differences',r.differences,'joined',r.joined,'employment',coalesce(r.employment_outcome,'pending'),'remedy',r.remedy,
    'contractRef',r.contract_ref,'employerRef',r.employer_ref,'representativeRef',r.representative_ref,'clientRef',r.client_ref,
    'reviewRef',r.review_ref,'remedyRef',r.remedy_ref,'acceptanceRef',r.acceptance_ref,'financeRef',r.finance_ref,'resolutionRef',r.resolution_ref,
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.revision desc),'[]'::jsonb) from (
      select e.revision,e.created_at,e.operation,e.snapshot->'differences' as differences,
        case e.operation when 'correct' then e.snapshot->>'review_ref' when 'fail' then e.snapshot->>'review_ref'
          when 'dispute' then e.snapshot->>'client_ref' when 'resolve' then e.snapshot->>'resolution_ref' end as note
      from global_private.employment_review_history e where e.case_id=item order by e.revision desc limit 50) h));
end $$;

create function public.global_employment_inbox(target uuid) returns table(item uuid, settlement boolean) language sql stable security definer set search_path='' as $$
  select c.id,coalesce(r.state in ('accepted','settled') and r.remedy in ('compensation','refund'),false) from public.employment_cases c join public.applications a on a.id=c.application_id
    left join global_private.employment_reviews r on r.case_id=c.id
    where global_private.verified() and exists(select 1 from public.case_stages s where s.case_id=c.id and s.domain='M18')
    and ((target is null and a.applicant_id=auth.uid()) or (target=c.owner_org and (
      global_private.allowed(target,'M18','stage.verify') or global_private.allowed(target,'M19','case.close')
      or (global_private.allowed(target,'M18','stage.record') and exists(select 1 from public.case_stages s where s.case_id=c.id and s.domain='M18' and s.responsible=auth.uid()))
      or (global_private.allowed(target,'M20','finance.reconcile') and r.remedy in ('compensation','refund') and r.state in ('accepted','settled')))))
$$;
revoke all on function public.global_employment_inbox(uuid) from public,anon,authenticated;
grant execute on function public.global_employment_inbox(uuid) to authenticated;

create function public.global_employment_step(item uuid, expected integer, operation text, evidence text, values_doc jsonb default null,
  has_joined boolean default null, representative text default null, remedy_type text default null, permits jsonb default null) returns void
language plpgsql security definer set search_path='' as $$
declare c public.employment_cases; r global_private.employment_reviews; desk jsonb; proof text:=trim(evidence);
begin
  select * into c from public.employment_cases where id=item and status='active' for update;
  if not found then raise insufficient_privilege; end if;
  desk:=public.global_employment_review(item);
  if expected is distinct from (desk->>'revision')::integer then raise exception 'Review changed' using errcode='40001'; end if;
  if operation is null or not ((desk->'actions') ? operation) then raise insufficient_privilege; end if;
  if proof is null or length(proof) not between 4 and 180 then raise exception 'Evidence required' using errcode='22023'; end if;
  select * into r from global_private.employment_reviews where case_id=item;
  if operation in ('contract','report') and not global_private.valid_employment_terms(values_doc) then raise exception 'Complete terms required' using errcode='22023'; end if;
  case operation
    when 'contract' then
      if values_doc->>'joining_date'='pending' then raise exception 'Contract date required' using errcode='22023'; end if;
      if r.case_id is not null then delete from global_private.employment_reviews where case_id=item; end if;
      insert into global_private.employment_reviews(case_id,revision,state,terms,contract_ref,author) values(item,expected,'contract',values_doc,proof,auth.uid());
    when 'approve' then update global_private.employment_reviews set state='approved',approver=auth.uid(),review_ref=proof where case_id=item;
    when 'report' then
      if not global_private.permit_checks_valid(r.terms,permits,false) or has_joined is null or representative is null or length(trim(representative)) not between 4 and 180
        or (has_joined and (values_doc->>'joining_date'='pending' or (values_doc->>'joining_date')::date>current_date))
        or (not has_joined and values_doc->>'joining_date'<>'pending')
        then raise exception 'Joining status and evidence required' using errcode='22023'; end if;
      update global_private.employment_reviews set state='reported',actual=values_doc,actual_permits=permits,joined=has_joined,employer_ref=proof,
        representative_ref=trim(representative),recorder=auth.uid(),client_ref=null,differences=global_private.employment_differences(terms,values_doc) where case_id=item;
    when 'acknowledge','dispute' then update global_private.employment_reviews set state=case operation when 'acknowledge' then 'acknowledged' else 'disputed' end,client_ref=proof where case_id=item;
    when 'verify','fail','correct' then update global_private.employment_reviews set state=case operation when 'verify' then 'verified' when 'fail' then 'failed' else 'correction' end,
      employment_outcome=case operation when 'verify' then 'verified' when 'fail' then 'failed' else 'pending' end,review_ref=proof where case_id=item;
    when 'propose' then
      if remedy_type is null or remedy_type not in ('replacement','compensation','refund','alternative') then raise exception 'Resolution type required' using errcode='22023'; end if;
      update global_private.employment_reviews set state='remedy',remedy=remedy_type,remedy_ref=proof,proposer=auth.uid(),acceptance_ref=null where case_id=item;
    when 'accept','decline' then update global_private.employment_reviews set state=case operation when 'accept' then 'accepted' else 'failed' end,acceptance_ref=proof where case_id=item;
    when 'settle' then update global_private.employment_reviews set state='settled',financier=auth.uid(),finance_ref=proof where case_id=item;
    when 'resolve' then
      update global_private.employment_reviews set state=case remedy when 'replacement' then 'replacement' else 'resolved' end,resolution_ref=proof,resolver=auth.uid() where case_id=item;
      if r.remedy<>'replacement' then update public.employment_cases set status='closed_with_resolution',closed_at=now() where id=item; end if;
  end case;
  update global_private.employment_reviews set revision=expected+1 where case_id=item returning * into r;
  insert into global_private.employment_review_history(case_id,revision,actor,operation,snapshot) values(item,r.revision,auth.uid(),operation,to_jsonb(r));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),c.owner_org,'employment.'||operation,item);
end $$;
revoke all on function global_private.permit_checks_valid(jsonb,jsonb,boolean),global_private.employment_fields(),global_private.valid_employment_terms(jsonb),global_private.employment_differences(jsonb,jsonb),
  global_private.employment_action(text,text,boolean,boolean,boolean,boolean,boolean,global_private.employment_reviews),global_private.guard_employment_outcome(),
  public.global_employment_review(uuid),public.global_employment_step(uuid,integer,text,text,jsonb,boolean,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.global_employment_review(uuid),public.global_employment_step(uuid,integer,text,text,jsonb,boolean,text,text,jsonb) to authenticated;
commit;
