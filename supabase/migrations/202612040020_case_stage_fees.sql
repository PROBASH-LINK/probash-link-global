begin;

-- Operators select an approved price version for a specific organization's country workflow.
create table global_private.workflow_stage_fees (
  org_id uuid not null, workflow_id uuid not null, position integer not null, policy_id uuid not null,
  primary key(org_id,workflow_id,position),
  foreign key(workflow_id,position) references public.country_stages(workflow_id,position),
  foreign key(org_id,policy_id) references public.finance_policies(org_id,id)
);
alter table global_private.workflow_stage_fees enable row level security;
alter table public.case_stages add column fee_policy uuid,
  add foreign key(owner_org,fee_policy) references public.finance_policies(org_id,id);
create table global_private.case_stage_receipts (
  case_id uuid not null, position integer not null, entry_id uuid primary key references public.finance_entries(id),
  foreign key(case_id,position) references public.case_stages(case_id,position)
);
create index receipts_by_stage on global_private.case_stage_receipts(case_id,position);
alter table global_private.case_stage_receipts enable row level security;
revoke all on global_private.workflow_stage_fees,global_private.case_stage_receipts from public,anon,authenticated;

create function global_private.snapshot_stage_fee() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select f.policy_id into new.fee_policy from public.employment_cases c
    join global_private.workflow_stage_fees f on f.org_id=c.owner_org and f.workflow_id=c.workflow_id
    where c.id=new.case_id and f.position=new.position;
  if new.fee_policy is not null and (new.domain not in ('M13','M15') or not exists (
    select 1 from public.finance_policies p where p.id=new.fee_policy and p.approved and p.book='recruitment'
    and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())
  )) then raise exception 'Fee policy unavailable' using errcode='23514'; end if;
  return new;
end $$;
create trigger snapshot_stage_fee before insert on public.case_stages for each row execute function global_private.snapshot_stage_fee();

create function global_private.settled_stage_fee(item uuid,step integer) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from global_private.case_stage_receipts r join public.finance_entries e on e.id=r.entry_id
    where r.case_id=item and r.position=step and e.reconciled_at is not null
    and not exists(select 1 from public.finance_entries v where v.reversal_of=e.id))
$$;
create function global_private.require_stage_payment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.verified_at is not null and new.fee_policy is not null
    and not global_private.settled_stage_fee(new.case_id,new.position)
    then raise exception 'Reconciled stage payment required' using errcode='23514'; end if;
  return new;
end $$;
create trigger require_stage_payment before update of verified_at on public.case_stages
  for each row execute function global_private.require_stage_payment();
create function global_private.require_case_payments() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='closed_successfully' and exists(select 1 from public.case_stages s where s.case_id=new.id
    and s.fee_policy is not null and not global_private.settled_stage_fee(s.case_id,s.position))
    then raise exception 'Stage payment requires reconciliation' using errcode='23514'; end if;
  return new;
end $$;
create trigger require_case_payments before update of status on public.employment_cases
  for each row execute function global_private.require_case_payments();

create function public.global_case_fee_desk(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',s.case_id,'step',s.position,'label',s.label,'currency',p.currency,
    'amount',p.amount::text,'version',p.version,'settled',global_private.settled_stage_fee(s.case_id,s.position),
    'pending',exists(select 1 from global_private.case_stage_receipts r join public.finance_entries e on e.id=r.entry_id
      where r.case_id=s.case_id and r.position=s.position and not exists(select 1 from public.finance_entries v where v.reversal_of=e.id and v.reconciled_at is not null)))
    order by s.due_at,s.case_id,s.position),'[]'::jsonb)
  from public.case_stages s join public.employment_cases c on c.id=s.case_id and c.status='active'
  join public.finance_policies p on p.id=s.fee_policy
  where s.owner_org=target and global_private.allowed(target,'M20','finance.enter')
$$;

create function public.global_case_fee_enter(target uuid,item uuid,step integer,receipt text,attempt uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare policy uuid; saved uuid; prev public.finance_entries;
begin
  if not global_private.allowed(target,'M20','finance.enter') then raise insufficient_privilege; end if;
  select s.fee_policy into policy from public.case_stages s join public.employment_cases c on c.id=s.case_id
    where c.id=item and s.owner_org=target and c.status='active' and s.position=step for update of c,s;
  if policy is null then raise insufficient_privilege; end if;
  select e.* into prev from global_private.case_stage_receipts r join public.finance_entries e on e.id=r.entry_id
    where r.case_id=item and r.position=step and not exists(select 1 from public.finance_entries v where v.reversal_of=e.id and v.reconciled_at is not null);
  if prev.id is not null and (prev.retry_key<>attempt or prev.maker<>auth.uid() or prev.reference<>trim(receipt))
    then raise exception 'Stage already has a receipt' using errcode='23505'; end if;
  saved:=public.global_finance_enter(target,policy,null,receipt,attempt);
  if exists(select 1 from global_private.case_stage_receipts r where r.entry_id=saved and (r.case_id,r.position)<>(item,step))
    then raise exception 'Receipt already linked' using errcode='23505'; end if;
  insert into global_private.case_stage_receipts values(item,step,saved) on conflict(entry_id) do nothing;
  return saved;
end $$;
revoke all on function global_private.snapshot_stage_fee(),global_private.settled_stage_fee(uuid,integer),
  global_private.require_stage_payment(),global_private.require_case_payments(),public.global_case_fee_desk(uuid),
  public.global_case_fee_enter(uuid,uuid,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.global_case_fee_desk(uuid),public.global_case_fee_enter(uuid,uuid,integer,text,uuid) to authenticated;
commit;
