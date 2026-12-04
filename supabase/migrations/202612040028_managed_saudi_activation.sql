begin;

-- Operator-approved managed Saudi contract. No default tenant, price or agency is seeded.
create table global_private.saudi_activation_rules (
  opportunity uuid primary key, org_id uuid not null, workflow uuid not null references public.country_workflows,
  agreement uuid not null references public.processing_agreements, fee_policy uuid not null,
  contract_ref text not null check(length(trim(contract_ref)) between 4 and 180),
  foreign key(org_id,opportunity) references public.opportunities(org_id,id),
  foreign key(org_id,fee_policy) references public.finance_policies(org_id,id)
);
create table global_private.recruitment_activations (
  application uuid primary key references public.applications, opportunity uuid not null references global_private.saudi_activation_rules,
  workflow uuid not null references public.country_workflows, agreement uuid not null references public.processing_agreements,
  policy uuid not null references public.finance_policies, status text not null check(status in
    ('interviewed','preliminary','submitted','entered','accounts_verified','admin_confirmed','approved')),
  interview_ref text not null, identity_ref text, documents_ref text, submitted_ref text,
  entry_id uuid unique references public.finance_entries, executive_id uuid references auth.users
);
alter table global_private.saudi_activation_rules enable row level security;
alter table global_private.recruitment_activations enable row level security;
revoke all on global_private.saudi_activation_rules,global_private.recruitment_activations from public,anon,authenticated;

create function global_private.activation_ready(rule global_private.saudi_activation_rules) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.country_workflows w join public.opportunities o on o.id=rule.opportunity
    join public.processing_agreements p on p.id=rule.agreement
    join public.organization_registrations l on l.org_id=p.licensed_agency and l.status='verified'
    join public.finance_policies f on f.id=rule.fee_policy and f.org_id=rule.org_id
    where w.id=rule.workflow and w.country='SA' and w.approved and o.org_id=rule.org_id and o.kind='jobs'
      and p.source_org=rule.org_id and global_private.current_agreement(p)
      and f.book='recruitment' and f.approved and f.effective_from<=now() and (f.effective_until is null or now()<f.effective_until))
$$;

create function global_private.activation_next(target uuid,applicant uuid,state text) returns text
language sql stable security definer set search_path='' as $$
  select case
    when state='preliminary' and auth.uid()=applicant and global_private.verified() then 'submit'
    when auth.uid()=applicant then null
    when state in ('new','interviewed') and global_private.allowed(target,'M10','recruitment.intake')
      then case state when 'new' then 'interview' else 'preliminary' end
    when state='submitted' and global_private.allowed(target,'M20','finance.enter') then 'enter'
    when state='entered' and global_private.allowed(target,'M20','activation.accounts')
      and global_private.allowed(target,'M20','finance.approve') then 'accounts'
    when state='accounts_verified' and global_private.allowed(target,'M20','activation.admin')
      and global_private.allowed(target,'M20','finance.reconcile') then 'confirm'
    when state='admin_confirmed' and global_private.executive() then 'activate' end
$$;

create function global_private.qualified_activation(application_id uuid, chosen_workflow uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from global_private.recruitment_activations x join public.applications a on a.id=x.application
    join global_private.saudi_activation_rules r on r.opportunity=a.opportunity_id
    join auth.users u on u.id=a.applicant_id
    join public.finance_entries e on e.id=x.entry_id and e.org_id=a.org_id
    join public.finance_policies f on f.id=r.fee_policy
    where x.application=application_id and x.workflow=chosen_workflow and (x.workflow,x.agreement,x.policy)=(r.workflow,r.agreement,r.fee_policy)
      and global_private.activation_ready(r) and x.status='approved' and x.identity_ref is not null and x.documents_ref is not null
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and e.policy_id=x.policy and e.policy_version=f.version and e.amount=f.amount and e.currency=f.currency
      and e.reversal_of is null and e.posted_at is not null and e.reconciled_at is not null
      and x.executive_id not in (a.applicant_id,e.maker,e.checker,e.reconciler)
      and not exists(select 1 from public.finance_entries v where v.reversal_of=e.id))
$$;

create function global_private.guard_managed_case() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.applications a join global_private.saudi_activation_rules r on r.opportunity=a.opportunity_id where a.id=new.application_id)
    and not global_private.qualified_activation(new.application_id,new.workflow_id) then raise insufficient_privilege; end if;
  return new;
end $$;
create trigger require_managed_activation before insert or update of application_id,workflow_id on public.employment_cases
  for each row execute function global_private.guard_managed_case();

create or replace function public.global_case_open(target uuid, application uuid, workflow uuid, officer uuid, first_deadline timestamptz) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
 if not (global_private.allowed(target,'M19','case.manage') or (coalesce(global_private.executive(),false) and global_private.qualified_activation(application,workflow))) or not exists(select 1 from public.memberships where org_id=target and person_id=officer and active) then raise insufficient_privilege; end if;
 perform 1 from public.applications a join public.opportunities o on o.id=a.opportunity_id where a.id=application and a.org_id=target and a.status='shortlisted' and o.kind='jobs' for share of a;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.country_workflows where id=workflow and approved for share;
 if not found or first_deadline<=now() then raise exception 'Workflow or deadline unavailable'; end if;
 if (select count(*) from public.country_stages where workflow_id=workflow and code in ('employment_verified','contract_verified','financial_reconciliation'))<>3 then raise exception 'Incomplete closure workflow'; end if;
 insert into public.employment_cases(application_id,workflow_id,owner_org) values(application,workflow,target) returning id into saved;
 insert into public.case_stages(case_id,owner_org,position,code,label,domain,responsible,due_at) select saved,target,position,code,label,domain,officer,first_deadline from public.country_stages where workflow_id=workflow;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'case.opened',saved);return saved;
end $$;

create function public.global_activation_step(item uuid, action_name text, evidence text, document_ref text, officer uuid, deadline timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare a public.applications; r global_private.saudi_activation_rules; x global_private.recruitment_activations;
  e public.finance_entries; saved uuid; proof text:=nullif(trim(evidence),'');
begin
  select * into a from public.applications where id=item and status='shortlisted' for update;
  if not found then raise insufficient_privilege; end if;
  select * into r from global_private.saudi_activation_rules where opportunity=a.opportunity_id and org_id=a.org_id for share;
  if not found or not global_private.activation_ready(r) then raise insufficient_privilege; end if;
  select * into x from global_private.recruitment_activations where application=item for update;
  if x.application is not null and (x.workflow,x.policy,x.agreement) is distinct from (r.workflow,r.fee_policy,r.agreement)
    then raise exception 'Contract changed' using errcode='40001'; end if;
  if action_name is null or global_private.activation_next(a.org_id,a.applicant_id,coalesce(x.status,'new')) is distinct from action_name
    then raise insufficient_privilege; end if;
  if action_name in ('interview','preliminary','submit') and (proof is null or length(proof) not between 4 and 140)
    then raise exception 'Evidence reference required' using errcode='22023'; end if;
  if x.entry_id is not null then
    select * into e from public.finance_entries where id=x.entry_id and org_id=a.org_id for update;
    if not found or e.policy_id<>r.fee_policy or e.reversal_of is not null or exists(select 1 from public.finance_entries where reversal_of=e.id)
      then raise insufficient_privilege; end if;
  end if;
  case action_name
    when 'interview' then
      insert into global_private.recruitment_activations(application,opportunity,workflow,agreement,policy,status,interview_ref)
        values(item,r.opportunity,r.workflow,r.agreement,r.fee_policy,'interviewed',proof);
    when 'preliminary' then
      if document_ref is null or length(trim(document_ref)) not between 4 and 140 or not exists(select 1 from auth.users where id=a.applicant_id
        and email_confirmed_at is not null and (banned_until is null or banned_until<=now())) then raise insufficient_privilege; end if;
      update global_private.recruitment_activations set identity_ref=proof,documents_ref=trim(document_ref),status='preliminary' where application=item;
    when 'submit' then
      update global_private.recruitment_activations set submitted_ref=proof,status='submitted' where application=item;
    when 'enter' then
      saved:=public.global_finance_enter(a.org_id,r.fee_policy,null,x.submitted_ref,gen_random_uuid());
      update global_private.recruitment_activations set entry_id=saved,status='entered' where application=item;
    when 'accounts' then
      if e.posted_at is null then perform public.global_finance_confirm(a.org_id,e.id,'post');
      elsif e.checker is distinct from auth.uid() then raise insufficient_privilege; end if;
      update global_private.recruitment_activations set status='accounts_verified' where application=item;
    when 'confirm' then
      if e.reconciled_at is null then perform public.global_finance_confirm(a.org_id,e.id,'reconcile');
      elsif e.reconciler is distinct from auth.uid() then raise insufficient_privilege; end if;
      update global_private.recruitment_activations set status='admin_confirmed' where application=item;
    when 'activate' then
      if officer is null or deadline is null or not isfinite(deadline) or deadline<=now() or officer=a.applicant_id then raise insufficient_privilege; end if;
      update global_private.recruitment_activations set executive_id=auth.uid(),status='approved' where application=item;
      perform public.global_case_open(a.org_id,item,r.workflow,officer,deadline);
  end case;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),a.org_id,'activation.'||action_name,item);
end $$;

create function public.global_activation_desk(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'title',o.title,'status',coalesce(x.status,'new'),
    'amount',p.amount::text,'currency',p.currency,'version',p.version,'agency',agency.display_name,'action',n.action,
    'reference',case when n.action in ('enter','accounts','confirm','activate') or auth.uid()=a.applicant_id then x.submitted_ref end,
    'officers',case when n.action='activate' then (select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',coalesce(nullif(m.designation,''),'Employee')) order by m.person_id),'[]'::jsonb)
      from public.memberships m where m.active and m.org_id=a.org_id and m.person_id<>a.applicant_id) end)
    order by a.created_at desc,a.id),'[]'::jsonb)
  from public.applications a join global_private.saudi_activation_rules r on r.opportunity=a.opportunity_id and r.org_id=a.org_id
    join public.opportunities o on o.id=r.opportunity join public.finance_policies p on p.id=r.fee_policy
    join public.processing_agreements g on g.id=r.agreement join public.organizations agency on agency.id=g.licensed_agency
    left join global_private.recruitment_activations x on x.application=a.id
    cross join lateral (select global_private.activation_next(a.org_id,a.applicant_id,coalesce(x.status,'new')) as action) n
  where global_private.verified() and a.status='shortlisted'
    and ((target is null and (a.applicant_id=auth.uid() or (global_private.executive() and n.action='activate')))
      or (target=a.org_id and n.action is not null and a.applicant_id<>auth.uid()))
$$;
revoke all on function global_private.activation_next(uuid,uuid,text),global_private.activation_ready(global_private.saudi_activation_rules),
  global_private.qualified_activation(uuid,uuid),global_private.guard_managed_case(),public.global_activation_step(uuid,text,text,text,uuid,timestamptz),
  public.global_activation_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_activation_step(uuid,text,text,text,uuid,timestamptz), public.global_activation_desk(uuid) to authenticated;
create function public.global_activation_available(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select jsonb_array_length(public.global_activation_desk(target))>0
$$;
revoke all on function public.global_activation_available(uuid) from public,anon,authenticated;
grant execute on function public.global_activation_available(uuid) to authenticated;
commit;
