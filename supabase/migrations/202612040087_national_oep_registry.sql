begin;

create table global_private.oep_registry_snapshots (
  id bigint generated always as identity primary key,
  source_url text not null check (source_url = 'https://www.oep.gov.bd/agencies'),
  retrieved_at timestamptz not null unique,
  imported_at timestamptz not null default clock_timestamp(),
  imported_by name not null default session_user,
  approval_reference text not null,
  record_count integer not null check (record_count between 1 and 10000)
);

create table global_private.oep_registry_rows (
  snapshot_id bigint not null references global_private.oep_registry_snapshots(id),
  rl_key text not null,
  rl text not null,
  agency_name text not null,
  office_address text not null,
  office_phone text not null,
  status text not null,
  valid_through date,
  original jsonb not null,
  primary key (snapshot_id, rl_key)
);

create index oep_registry_search_name on global_private.oep_registry_rows
  (snapshot_id, lower(agency_name) text_pattern_ops);
create index oep_registry_search_terms on global_private.oep_registry_rows
  using gin (to_tsvector('simple', agency_name));
create index oep_registry_search_status on global_private.oep_registry_rows
  (snapshot_id, status, valid_through);

create table global_private.oep_registry_changes (
  snapshot_id bigint not null references global_private.oep_registry_snapshots(id),
  rl_key text not null,
  change_kind text not null check (change_kind in ('added', 'changed', 'missing')),
  prior_status text,
  next_status text,
  prior_valid_through date,
  next_valid_through date,
  primary key (snapshot_id, rl_key)
);

alter table global_private.oep_registry_snapshots enable row level security;
alter table global_private.oep_registry_rows enable row level security;
alter table global_private.oep_registry_changes enable row level security;
revoke all on global_private.oep_registry_snapshots, global_private.oep_registry_rows,
  global_private.oep_registry_changes from public, anon, authenticated;

create function global_private.oep_rl_key(value text) returns text
language sql immutable strict set search_path = '' as $$
  with cleaned as (
    select regexp_replace(upper(translate(btrim(value), '০১২৩৪৫৬৭৮৯', '0123456789')), '^RL[[:space:]-]*', '') as digits
  )
  select case when digits ~ '^[0-9]{1,12}$' then coalesce(nullif(ltrim(digits, '0'), ''), '0') end
  from cleaned
$$;
revoke all on function global_private.oep_rl_key(text) from public, anon, authenticated;

create function public.global_import_oep_registry(
  retrieved timestamptz, declared_count integer, approval text, records jsonb
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  selected_id bigint;
  prior_id bigint;
  prior_retrieved timestamptz;
begin
  if retrieved is null or not isfinite(retrieved) or retrieved > clock_timestamp()
    or approval is null or length(btrim(approval)) not between 4 and 180
    or declared_count is null or declared_count not between 1 and 10000
    or jsonb_typeof(records) is distinct from 'array' then
    raise exception 'Invalid OEP snapshot envelope' using errcode = '22023';
  end if;
  if jsonb_array_length(records) <> declared_count then
    raise exception 'OEP declared count differs from supplied rows' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('global-oep-registry', 87));
  select id, retrieved_at into prior_id, prior_retrieved
    from global_private.oep_registry_snapshots order by retrieved_at desc limit 1;
  if prior_retrieved is not null and retrieved <= prior_retrieved then
    raise exception 'OEP snapshot must be newer than the current snapshot' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(records) row_data
    where jsonb_typeof(row_data) is distinct from 'object'
      or exists (select 1 from unnest(array['rl','name','address','phone','status','validityText','sourceId']) field
         where jsonb_typeof(row_data->field) is distinct from 'string')
      or not (row_data ? 'validThrough')
      or coalesce(jsonb_typeof(row_data->'validThrough'), '') not in ('string','null')
      or global_private.oep_rl_key(row_data->>'rl') is null
      or length(btrim(row_data->>'name')) not between 1 and 300
      or length(btrim(row_data->>'status')) not between 1 and 80
      or length(row_data->>'rl') > 32 or length(row_data->>'address') > 900
      or length(row_data->>'phone') > 250 or length(row_data->>'sourceId') > 120
      or length(row_data->>'validityText') > 80
      or ((row_data->>'validThrough') is not null and (row_data->>'validThrough') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
  ) then
    raise exception 'Invalid OEP registry row' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(records) row_data
    where case when (row_data->>'validThrough') is null then
      lower(btrim(row_data->>'validityText')) not in ('', '-', 'n/a')
    else
      to_char((row_data->>'validThrough')::date, 'DD/Mon/YYYY') <> btrim(row_data->>'validityText')
      and (row_data->>'validThrough') <> btrim(row_data->>'validityText')
    end
  ) then
    raise exception 'Parsed validity differs from the OEP value' using errcode = '22023';
  end if;
  insert into global_private.oep_registry_snapshots(source_url, retrieved_at, approval_reference, record_count)
    values ('https://www.oep.gov.bd/agencies', retrieved, approval, declared_count) returning id into selected_id;
  insert into global_private.oep_registry_rows
    (snapshot_id, rl_key, rl, agency_name, office_address, office_phone, status, valid_through, original)
  select selected_id, global_private.oep_rl_key(row_data->>'rl'), row_data->>'rl', row_data->>'name',
    row_data->>'address', row_data->>'phone', btrim(row_data->>'status'), (row_data->>'validThrough')::date,
    jsonb_build_object('rl', row_data->'rl', 'name', row_data->'name', 'address', row_data->'address',
      'phone', row_data->'phone', 'status', row_data->'status', 'validityText', row_data->'validityText',
      'validThrough', row_data->'validThrough', 'sourceId', row_data->'sourceId')
  from jsonb_array_elements(records) row_data;

  insert into global_private.oep_registry_changes
  select selected_id, coalesce(n.rl_key, p.rl_key),
    case when p.rl_key is null then 'added' when n.rl_key is null then 'missing' else 'changed' end,
    p.status, n.status, p.valid_through, n.valid_through
  from (select * from global_private.oep_registry_rows where snapshot_id = prior_id) p
  full join (select * from global_private.oep_registry_rows where snapshot_id = selected_id) n using (rl_key)
  where p.rl_key is null or n.rl_key is null or
    (p.rl, p.agency_name, p.office_address, p.office_phone, p.status, p.valid_through, p.original->>'validityText')
      is distinct from
    (n.rl, n.agency_name, n.office_address, n.office_phone, n.status, n.valid_through, n.original->>'validityText');
  return selected_id;
end $$;
revoke all on function public.global_import_oep_registry(timestamptz,integer,text,jsonb) from public, anon, authenticated;
do $$
begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant execute on function public.global_import_oep_registry(timestamptz,integer,text,jsonb) to service_role;
  end if;
end $$;

create function public.global_search_oep_registry(
  query text default '', status_filter text default '', validity text default '', page integer default 1
) returns jsonb
language sql stable security definer set search_path = '' as $$
  with current_snapshot as (
    select id, retrieved_at, record_count from global_private.oep_registry_snapshots order by retrieved_at desc limit 1
  ), filters as (
    select lower(left(btrim(coalesce(query, '')), 180)) as term,
      global_private.oep_rl_key(left(btrim(query), 180)) as exact_rl,
      coalesce(status_filter, '') as selected_status,
      (now() at time zone 'Asia/Dhaka')::date as today
  ), matched as (
    select r.* from current_snapshot s join global_private.oep_registry_rows r on r.snapshot_id = s.id cross join filters f
    where (f.term = '' or r.rl_key = f.exact_rl
      or starts_with(lower(r.agency_name), f.term)
      or to_tsvector('simple', r.agency_name) @@ plainto_tsquery('simple', f.term))
      and (f.selected_status = '' or r.status = f.selected_status)
      and (coalesce(validity,'') = '' or (validity = 'current' and r.valid_through >= f.today)
        or (validity = 'past' and r.valid_through < f.today) or (validity = 'unknown' and r.valid_through is null))
  ), windowed as (
    select * from matched order by lower(agency_name), rl_key
      limit 25 offset ((least(greatest(page, 1), 400) - 1) * 25)
  )
  select jsonb_build_object(
    'retrievedAt', (select retrieved_at from current_snapshot),
    'recordCount', coalesce((select record_count from current_snapshot), 0),
    'total', (select count(*) from matched),
    'statuses', coalesce((select jsonb_agg(status order by status) from (
      select distinct r.status from current_snapshot s join global_private.oep_registry_rows r on r.snapshot_id = s.id
    ) states), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'rl', rl, 'name', agency_name, 'address', office_address,
      'phone', case when office_phone ~ '[0-9]' and office_phone ~ '^[0-9 +(),./&;-]+$' then office_phone end,
      'status', original->>'status', 'validityText', original->>'validityText'
    ) order by lower(agency_name), rl_key) from windowed), '[]'::jsonb)
  )
$$;
revoke all on function public.global_search_oep_registry(text,text,text,integer) from public, anon, authenticated;
grant execute on function public.global_search_oep_registry(text,text,text,integer) to anon, authenticated;
commit;
