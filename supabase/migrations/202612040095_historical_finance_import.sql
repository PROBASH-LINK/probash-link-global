begin;

create unique index finance_history_application_org on public.applications(org_id,id);

alter table public.finance_entries
  add column historical_batch uuid,
  add column historical_digest bytea,
  add column historical_application uuid,
  add column historical_passport_case uuid references public.processing_cases(id),
  add column historical_kind text,
  add column historical_refund_of uuid,
  add foreign key (org_id,historical_refund_of) references public.finance_entries(org_id,id),
  add foreign key (org_id,historical_application) references public.applications(org_id,id),
  add constraint finance_historical_shape check (
    (historical_batch is null and historical_digest is null and historical_application is null
      and historical_passport_case is null and historical_kind is null and historical_refund_of is null)
    or
    (historical_batch is not null and historical_digest is not null and historical_application is not null
      and historical_kind is not null and historical_kind in ('opening','charge','payment','refund','reversal')
      and ((historical_kind='refund')=(historical_refund_of is not null))
      and posted_at is not null and reconciled_at is not null
      and entered_at <= posted_at and posted_at <= reconciled_at)
  );

create index finance_historical_batch_idx on public.finance_entries(org_id,historical_batch)
  where historical_batch is not null;
create unique index finance_historical_reference_idx on public.finance_entries(org_id,historical_application,historical_kind,lower(reference))
  where historical_batch is not null;

create function global_private.guard_live_finance_reversal() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.historical_batch is not null then raise exception 'Historical ledger entries are immutable'; end if;
    return new;
  end if;
  if new.historical_batch is null and new.reversal_of is not null and exists (
    select from public.finance_entries e where e.org_id=new.org_id and e.id=new.reversal_of
      and e.historical_batch is not null
  ) then raise exception 'Historical entries require a reviewed historical adjustment'; end if;
  return new;
end $$;
create trigger guard_live_finance_reversal before insert or update on public.finance_entries
  for each row execute function global_private.guard_live_finance_reversal();

-- This function is owner-only. These three people attest the migration, not the
-- original transaction. The original actor evidence stays in the sealed packet.
create function global_private.import_historical_finance(
  target uuid, batch uuid, reviewers uuid[], items jsonb, expected jsonb
) returns integer language plpgsql set search_path='' as $$
declare
  receipt bytea;
  row_count integer;
  calculated jsonb;
  item record;
  policy public.finance_policies;
  mapping global_private.journal_mappings;
  prior public.finance_entries;
  linked public.finance_entries;
  inserted integer := 0;
begin
  if target is null or batch is null or coalesce(array_length(reviewers,1),0)<>3
    or (select count(distinct id) from unnest(reviewers) as ids(id))<>3
    or jsonb_typeof(items) is distinct from 'array' or jsonb_typeof(expected) is distinct from 'array' then
    raise exception 'Historical finance requires a scoped batch and three distinct reviewers';
  end if;
  row_count := jsonb_array_length(items);
  if row_count=0 then raise exception 'Empty historical finance batch'; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,95));
  if (select count(*) from unnest(reviewers) with ordinality as reviewer(id,position)
    join auth.users u on u.id=reviewer.id
    join public.memberships m on m.org_id=target and m.person_id=u.id and m.active
    join public.organizations o on o.id=m.org_id and o.active
    join public.entitlements t on t.org_id=m.org_id and t.module='M20'
    where t.starts_at<=now() and (t.ends_at is null or t.ends_at>now())
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and not exists(select from public.executive_assignments x where x.person_id=u.id)
      and exists(select from public.permission_grants p where p.org_id=m.org_id and p.person_id=m.person_id
        and p.permission in (case reviewer.position when 1 then 'finance.enter' when 2 then 'finance.approve' else 'finance.reconcile' end,
          case reviewer.position when 1 then 'M20:finance.enter' when 2 then 'M20:finance.approve' else 'M20:finance.reconcile' end)
        and (p.expires_at is null or p.expires_at>now())))<>3
  then raise exception 'Historical finance reviewer authority is incomplete'; end if;

  receipt := sha256(convert_to(jsonb_build_array(target,batch,reviewers,items,expected)::text,'UTF8'));
  if exists(select from public.finance_entries e where e.org_id=target and e.historical_batch=batch and e.historical_digest<>receipt)
  then raise exception 'Historical finance batch digest conflict'; end if;
  if (select count(*) from public.finance_entries e where e.org_id=target and e.historical_batch=batch) not in (0,row_count)
  then raise exception 'Historical finance incomplete prior batch'; end if;
  if (select count(distinct (r->>'id')::uuid) from jsonb_array_elements(items) r)<>row_count
  then raise exception 'Historical finance requires distinct stable entry IDs'; end if;

  for item in
    select * from jsonb_to_recordset(items) as facts(
      id uuid, application uuid, passport_case uuid, policy_id uuid, kind text, reference text,
      amount numeric, entered_at timestamptz, posted_at timestamptz, reconciled_at timestamptz, related_entry uuid
    ) order by (kind in ('refund','reversal')), posted_at,id
  loop
    if item.application is null or item.kind is null or item.kind not in ('opening','charge','payment','refund','reversal')
      or item.reference is null or length(trim(item.reference)) not between 4 and 140
      or item.amount is null or abs(item.amount)>=100000000000000 or item.amount<>round(item.amount,2) or item.amount=0
      or item.entered_at is null or item.posted_at is null or item.reconciled_at is null
      or not isfinite(item.entered_at) or not isfinite(item.posted_at) or not isfinite(item.reconciled_at)
      or item.entered_at>item.posted_at or item.posted_at>item.reconciled_at or item.reconciled_at>now()
      or ((item.kind in ('refund','reversal')) <> (item.related_entry is not null))
      or (item.kind<>'opening' and item.kind not in ('refund','reversal') and item.amount<0)
      or (item.kind in ('refund','reversal') and item.amount>=0)
    then raise exception 'Invalid historical finance record'; end if;

    perform 1 from public.applications a where a.org_id=target and a.id=item.application and a.applicant_id<>all(reviewers)
      and not exists(select from public.executive_assignments x where x.person_id=a.applicant_id)
      and (item.passport_case is null or exists(
        select from public.processing_cases c where c.id=item.passport_case and c.application_id=a.id));
    if not found then raise exception 'Historical finance application or passport scope conflict'; end if;

    select * into policy from public.finance_policies p where p.org_id=target and p.id=item.policy_id
      and p.approved and p.book='recruitment' for share;
    if not found then raise exception 'Historical recruitment finance policy requires approval'; end if;
    select * into mapping from global_private.journal_mappings m where m.org_id=target and m.policy_id=policy.id
      and m.policy_version=policy.version and m.decision='approved' for share;
    if not found then raise exception 'Historical finance account mapping requires approval'; end if;

    if item.related_entry is not null then
      select * into linked from public.finance_entries e where e.org_id=target and e.id=item.related_entry
        and e.historical_application=item.application and e.historical_passport_case is not distinct from item.passport_case
        and e.historical_kind in ('charge','payment') and e.posted_at<=item.posted_at
        and e.policy_id=policy.id and e.policy_version=policy.version;
      if not found or (item.kind='refund' and linked.historical_kind <> 'payment')
        or (item.kind='reversal' and item.amount<>-linked.amount)
        or (item.kind='refund' and abs(item.amount)>linked.amount) then
        raise exception 'Historical finance refund or reversal parent conflict';
      end if;
    end if;

    select * into prior from public.finance_entries e where e.id=item.id or (e.org_id=target and e.retry_key=item.id);
    if found then
      if prior.org_id<>target or prior.historical_batch is distinct from batch or prior.historical_digest is distinct from receipt
         or not exists(select from global_private.posted_journals j where j.org_id=target and j.entry_id=item.id)
      then raise exception 'Historical finance entry conflict'; end if;
      continue;
    end if;

    -- INSERT with original dates. The live posting trigger runs only on a status UPDATE.
    insert into public.finance_entries(id,org_id,policy_id,policy_version,book,currency,amount,
      reference,retry_key,reversal_of,maker,checker,reconciler,entered_at,posted_at,reconciled_at,
      historical_batch,historical_digest,historical_application,historical_passport_case,historical_kind,historical_refund_of)
    values(item.id,target,policy.id,policy.version,policy.book,policy.currency,item.amount,
      trim(item.reference),item.id,case when item.kind='reversal' then item.related_entry end,
      reviewers[1],reviewers[2],reviewers[3],item.entered_at,item.posted_at,item.reconciled_at,
      batch,receipt,item.application,item.passport_case,item.kind,case when item.kind='refund' then item.related_entry end);
    insert into global_private.posted_journals(entry_id,org_id,mapping_id,debit,credit,amount,currency,book,posted_at)
    values(item.id,target,mapping.id,
      case when item.amount<0 then mapping.credit else mapping.debit end,
      case when item.amount<0 then mapping.debit else mapping.credit end,
      abs(item.amount),policy.currency,policy.book,item.posted_at);
    inserted := inserted+1;

  end loop;

  if exists (
    select from public.finance_entries current_entry
    join public.applications a on (a.org_id,a.id)=(current_entry.org_id,current_entry.historical_application)
    join public.applications peer on peer.org_id=a.org_id and peer.applicant_id=a.applicant_id
    join public.finance_entries e on (e.org_id,e.historical_application)=(peer.org_id,peer.id)
      and e.book=current_entry.book and e.currency=current_entry.currency and e.id<>current_entry.id
    where current_entry.org_id=target and current_entry.historical_batch=batch and e.historical_batch is not null
      and ((current_entry.historical_kind='opening' and (e.historical_kind='opening' or current_entry.posted_at>e.posted_at))
        or (e.historical_kind='opening' and e.posted_at>current_entry.posted_at))
  ) then raise exception 'Historical opening balance overlaps another opening or follows activity'; end if;

  if exists (
    select from public.finance_entries affected
    join public.finance_entries p on p.org_id=target and p.id=coalesce(affected.historical_refund_of,affected.reversal_of)
    join public.finance_entries f on f.org_id=target and p.id=coalesce(f.historical_refund_of,f.reversal_of)
    where affected.org_id=target and affected.historical_batch=batch
    group by p.id,p.amount,affected.id
    having sum(abs(f.amount))>p.amount
  ) then raise exception 'Historical finance refund or reversal exceeds its source payment'; end if;

  if exists (
    select from public.finance_entries e
    join public.applications a on (a.org_id,a.id)=(e.org_id,e.historical_application)
    left join global_private.posted_journals j on (j.org_id,j.entry_id)=(e.org_id,e.id)
    left join public.finance_entries parent on (parent.org_id,parent.id)=(e.org_id,e.reversal_of)
    left join lateral (
      select c.receivable from jsonb_to_recordset(expected)
        as c(client uuid,book text,currency text,receivable text)
      where (c.client,c.book,c.currency)=(a.applicant_id,e.book,e.currency)
    ) control on true
    where e.org_id=target and e.historical_batch=batch and (
      control.receivable is null or control.receivable !~ '^[A-Z0-9][A-Z0-9._-]{0,39}$' or j.entry_id is null
      or (j.amount,j.currency,j.book,j.posted_at) is distinct from (abs(e.amount),e.currency,e.book,e.posted_at)
      or (case when j.debit=control.receivable then j.amount when j.credit=control.receivable then -j.amount else 0 end)
        <> case when e.historical_kind in ('opening','charge') then e.amount
                when e.historical_kind in ('payment','refund') or parent.historical_kind='payment' then -e.amount
                else e.amount end
    )
  ) then raise exception 'Historical finance receivable account mismatch'; end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.client,t.book,t.currency),'[]'::jsonb) into calculated
  from (
    select a.applicant_id as client,e.book,e.currency,control.receivable,count(*) as records,
      coalesce(sum(e.amount) filter(where e.historical_kind='opening'),0)::numeric(16,2) as opening,
      coalesce(sum(e.amount) filter(where e.historical_kind='charge'),0)::numeric(16,2) as charged,
      coalesce(sum(e.amount) filter(where e.historical_kind='payment'),0)::numeric(16,2) as collected,
      coalesce(-sum(e.amount) filter(where e.historical_kind='refund'),0)::numeric(16,2) as refunded,
      coalesce(-sum(e.amount) filter(where e.historical_kind='reversal' and original.historical_kind='charge'),0)::numeric(16,2) as reversed_charges,
      coalesce(-sum(e.amount) filter(where e.historical_kind='reversal' and original.historical_kind='payment'),0)::numeric(16,2) as reversed_payments
    from public.finance_entries e
    join public.applications a on (a.org_id,a.id)=(e.org_id,e.historical_application)
    left join public.finance_entries original on (original.org_id,original.id)=(e.org_id,e.reversal_of)
    join lateral (
      select c.receivable from jsonb_to_recordset(expected) as c(client uuid,book text,currency text,receivable text)
      where (c.client,c.book,c.currency)=(a.applicant_id,e.book,e.currency)
    ) control on true
    where e.org_id=target and e.historical_batch=batch group by a.applicant_id,e.book,e.currency,control.receivable
  ) t;
  select jsonb_agg(value || jsonb_build_object('closing',
    (value->>'opening')::numeric+(value->>'charged')::numeric-(value->>'collected')::numeric
      +(value->>'refunded')::numeric-(value->>'reversed_charges')::numeric+(value->>'reversed_payments')::numeric)
    order by value->>'client',value->>'book',value->>'currency') into calculated from jsonb_array_elements(calculated);
  if calculated is distinct from expected then raise exception 'Historical finance reconciliation mismatch'; end if;

  if inserted>0 then
    insert into public.activity_log(actor,org_id,event,resource)
      values(reviewers[1],target,'finance.historical_import',batch);
  end if;
  return inserted;
end $$;

create function global_private.historical_finance_snapshot(target uuid,batch uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'entries',coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb),
    'journals',coalesce(jsonb_agg(to_jsonb(j) order by e.id) filter(where j.entry_id is not null),'[]'::jsonb))
  from public.finance_entries e left join global_private.posted_journals j on (j.org_id,j.entry_id)=(e.org_id,e.id)
  where e.org_id=target and e.historical_batch=batch
$$;

create function global_private.rollback_historical_finance(target uuid,batch uuid,digest bytea,reviewer uuid)
returns integer language plpgsql set search_path='' as $$
declare actor_id uuid; removed integer;
begin
  if target is null or batch is null or reviewer is null or octet_length(digest) is distinct from 32 then
    raise exception 'Historical finance rollback requires a verified batch digest';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,95));
  select e.reconciler into actor_id from public.finance_entries e where e.org_id=target and e.historical_batch=batch limit 1;
  if not found then return 0; end if;
  if reviewer<>actor_id then raise exception 'Historical finance rollback requires its independent reviewer'; end if;
  if exists(select from public.finance_entries e where e.org_id=target and e.historical_batch=batch
    and e.historical_digest is distinct from digest) then raise exception 'Historical finance rollback digest conflict'; end if;
  delete from global_private.posted_journals j using public.finance_entries e
    where (j.org_id,j.entry_id)=(e.org_id,e.id) and e.org_id=target and e.historical_batch=batch;
  delete from public.finance_entries e where e.org_id=target and e.historical_batch=batch;
  get diagnostics removed=row_count;
  insert into public.activity_log(actor,org_id,event,resource)
    values(actor_id,target,'finance.historical_rollback',batch);
  return removed;
end $$;

create or replace function public.global_finance_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=global_private.global_finance_desk(target);
begin
  desk:=jsonb_set(desk,'{policies}',(select coalesce(jsonb_agg(x.policy order by x.pos),'[]')
    from jsonb_array_elements(desk->'policies') with ordinality x(policy,pos) join public.finance_policies p on p.id=(x.policy->>'id')::uuid
    where p.book not in('payroll','commission','pilgrimage')));
  return jsonb_set(desk,'{entries}',(select coalesce(jsonb_agg(
    case when e.historical_batch is not null
      then x.entry || '{"historical":true,"canReverse":false}'::jsonb
      else x.entry end order by x.pos),'[]'::jsonb)
    from jsonb_array_elements(desk->'entries') with ordinality x(entry,pos) join public.finance_entries e on e.org_id=target and e.id=(x.entry->>'id')::uuid));
end $$;

-- Historical balances are reviewed through journals and client controls. The
-- operational dashboard still summarizes live reconciliations only.
create or replace function public.global_create_executive_report(target uuid,first_day date,last_day date,attempt uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare start_at timestamptz; until_at timestamptz; snapshot jsonb; prior global_private.executive_reports;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  if attempt is null or first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day)
    or last_day<first_day or last_day>(now() at time zone 'UTC')::date or last_day-first_day>365
    then raise exception 'Invalid UTC reporting period' using errcode='22023'; end if;
  perform 1 from public.organizations where id=target and active for share;
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,37));
  select * into prior from global_private.executive_reports where id=attempt;
  if found then
    if (prior.org_id,prior.first_day,prior.last_day,prior.generated_by) is distinct from (target,first_day,last_day,auth.uid())
      then raise insufficient_privilege; end if;
    return prior.id;
  end if;
  start_at:=first_day::timestamp at time zone 'UTC';
  until_at:=(last_day+1)::timestamp at time zone 'UTC';
  select jsonb_build_object(
    'leads',(select count(*) from public.crm_leads where org_id=target and created_at>=start_at and created_at<until_at),
    'successful',(select count(*) from public.employment_cases where owner_org=target and status='closed_successfully' and closed_at>=start_at and closed_at<until_at),
    'resolved',(select count(*) from public.employment_cases where owner_org=target and status='closed_with_resolution' and closed_at>=start_at and closed_at<until_at),
    'disputes',(select count(*) from public.case_disputes d join public.employment_cases c on c.id=d.case_id where c.owner_org=target and d.created_at>=start_at and d.created_at<until_at),
    'ledger',coalesce((select jsonb_agg(to_jsonb(t) order by t.currency,t.book) from (
      select currency,book,count(*) as entries,sum(amount)::text as net from public.finance_entries where org_id=target and historical_batch is null and reconciled_at>=start_at and reconciled_at<until_at group by currency,book
    ) t),'[]'::jsonb)) into snapshot;
  insert into global_private.executive_reports values(attempt,target,first_day,last_day,auth.uid(),now(),snapshot);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'executive.report_saved',attempt);
  return attempt;
end $$;

revoke all on function global_private.guard_live_finance_reversal(),
  global_private.rollback_historical_finance(uuid,uuid,bytea,uuid),
  global_private.historical_finance_snapshot(uuid,uuid),
  global_private.import_historical_finance(uuid,uuid,uuid[],jsonb,jsonb)
  from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    revoke all on function global_private.guard_live_finance_reversal(),
      global_private.rollback_historical_finance(uuid,uuid,bytea,uuid),
      global_private.historical_finance_snapshot(uuid,uuid),
      global_private.import_historical_finance(uuid,uuid,uuid[],jsonb,jsonb) from service_role;
  end if;
end $$;
commit;
