begin;

alter table global_private.subscription_offers
  add column seat_limit integer check (seat_limit >= 0),
  add column branch_limit integer check (branch_limit >= 0);

-- A version's total organization ceilings are part of the terms reviewed by the publisher.
create function public.global_subscription_offer_with_limits(
  code text, revision text, title text, term text, days integer, price numeric, money text,
  package text[], proof text, seats integer, branches integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
  item := public.global_subscription_offer(code, revision, title, term, days, price, money, package, proof);
  update global_private.subscription_offers set seat_limit=seats, branch_limit=branches where id=item;
  return item;
end $$;

create or replace function public.global_subscription_catalog() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'plan',plan,'version',version,'period',period,'days',trial_days,
    'amount',amount::text,'currency',currency,'modules',modules,'seats',seat_limit,'branches',branch_limit)
    order by label,period,version),'[]'::jsonb)
    from global_private.subscription_offers where published_at is not null and ended_at is null
$$;

create function public.global_subscription_terms_desk(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb := public.global_subscription_desk(target);
begin
  return desk || jsonb_build_object(
    'drafts',(select coalesce(jsonb_agg(x || jsonb_build_object('seats',o.seat_limit,'branches',o.branch_limit) order by pos),'[]')
      from jsonb_array_elements(desk->'drafts') with ordinality d(x,pos)
      join global_private.subscription_offers o on o.id=(x->>'id')::uuid),
    'requests',(select coalesce(jsonb_agg(x || jsonb_build_object('seats',o.seat_limit,'branches',o.branch_limit) order by pos),'[]')
      from jsonb_array_elements(desk->'requests') with ordinality d(x,pos)
      join global_private.subscription_requests r on r.id=(x->>'id')::uuid
      join global_private.subscription_offers o on o.id=r.offer)
  );
end $$;

-- Updating a shared row serializes both capacity growth and approval, including snapshot isolation.
create table global_private.subscription_capacity_locks (
  org_id uuid primary key references public.organizations
);
alter table global_private.subscription_capacity_locks enable row level security;
revoke all on global_private.subscription_capacity_locks from public,anon,authenticated;
create function global_private.lock_subscription_capacity(target uuid) returns void
language sql volatile security definer set search_path='' as $$
  insert into global_private.subscription_capacity_locks(org_id) values(target)
  on conflict(org_id) do update set org_id=excluded.org_id
$$;

create function global_private.check_capacity_agreement() returns trigger
language plpgsql security definer set search_path='' as $$
declare terms global_private.subscription_offers;
begin
  select * into strict terms from global_private.subscription_offers where id=new.offer;
  if terms.seat_limit is null and terms.branch_limit is null then return new; end if;
  perform global_private.lock_subscription_capacity(new.org_id);
  if exists (
    select 1 from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
    where r.org_id=new.org_id and r.id<>new.id and r.state='active'
      and r.start_at<new.end_at and new.start_at<r.end_at and
      ((o.seat_limit is not null and terms.seat_limit is not null and o.seat_limit<>terms.seat_limit)
       or (o.branch_limit is not null and terms.branch_limit is not null and o.branch_limit<>terms.branch_limit))
  ) then raise exception 'Overlapping agreements specify conflicting organization ceilings' using errcode='23514'; end if;
  return new;
end $$;
create trigger subscription_capacity_agreement before insert or update of state,start_at,end_at,org_id,offer
  on global_private.subscription_requests for each row when (new.state='active')
  execute function global_private.check_capacity_agreement();

create function global_private.check_capacity_growth() returns trigger
language plpgsql security definer set search_path='' as $$
declare ceiling integer; used bigint; branches boolean := tg_table_name='organization_units';
begin
  if not new.active then return null; end if;
  if branches then
    if new.kind<>'branch' then return null; end if;
    if tg_op='UPDATE' then
      if old.active and old.kind='branch' and old.org_id=new.org_id then return null; end if;
    end if;
  elsif tg_op='UPDATE' then
    if old.active and old.org_id=new.org_id then return null; end if;
  end if;
  perform global_private.lock_subscription_capacity(new.org_id);
  select min(case when branches then o.branch_limit else o.seat_limit end) into ceiling
    from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
    where r.org_id=new.org_id and r.state='active' and r.start_at<=statement_timestamp() and statement_timestamp()<r.end_at;
  if ceiling is null then return null; end if;
  if branches then
    select count(*) into used from global_private.organization_units where org_id=new.org_id and active and kind='branch';
  else
    select count(*) into used from public.memberships where org_id=new.org_id and active;
  end if;
  if used>ceiling then raise exception 'Contract capacity reached' using errcode='23514'; end if;
  return null;
end $$;
create trigger subscription_seat_growth after insert or update of active,org_id on public.memberships
  for each row execute function global_private.check_capacity_growth();
create trigger subscription_branch_growth after insert or update of active,org_id,kind on global_private.organization_units
  for each row execute function global_private.check_capacity_growth();

revoke all on function global_private.check_capacity_growth(),global_private.check_capacity_agreement(),
  global_private.lock_subscription_capacity(uuid),public.global_subscription_terms_desk(uuid),
  public.global_subscription_offer_with_limits(text,text,text,text,integer,numeric,text,text[],text,integer,integer)
  from public,anon,authenticated;
grant execute on function public.global_subscription_terms_desk(uuid),
  public.global_subscription_offer_with_limits(text,text,text,text,integer,numeric,text,text[],text,integer,integer) to authenticated;
commit;
