begin;

create table global_private.attendance_intervals (
  id uuid primary key,
  org_id uuid not null,
  employee uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  foreign key(org_id,employee) references public.memberships(org_id,person_id),
  check(ended_at is null or ended_at >= started_at)
);
create unique index attendance_one_open on global_private.attendance_intervals(org_id,employee) where ended_at is null;
create index attendance_recent on global_private.attendance_intervals(org_id,employee,started_at desc);
alter table global_private.attendance_intervals enable row level security;
revoke all on global_private.attendance_intervals from public,anon,authenticated;

create function public.global_attendance_access(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M21','attendance.record')
$$;
create function public.global_my_attendance(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_attendance_access(target) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.started_at desc,r.id),'[]'::jsonb) from (
    select id,started_at,ended_at from global_private.attendance_intervals
    where org_id=target and employee=auth.uid() order by started_at desc,id limit 31
  ) r);
end $$;

create function public.global_record_attendance(target uuid, item uuid, operation text) returns void
language plpgsql security definer set search_path='' as $$
declare prior global_private.attendance_intervals;
begin
  if not public.global_attendance_access(target) then raise insufficient_privilege; end if;
  if item is null or operation is null or operation not in ('in','out') then
    raise exception 'Invalid attendance request' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||auth.uid()::text,41));
  select * into prior from global_private.attendance_intervals
    where id=item and org_id=target and employee=auth.uid();
  if operation='in' then
    if found then return; end if;
    insert into global_private.attendance_intervals(id,org_id,employee) values(item,target,auth.uid());
  else
    if not found then raise insufficient_privilege; end if;
    if prior.ended_at is not null then return; end if;
    update global_private.attendance_intervals set ended_at=clock_timestamp()
      where id=prior.id and org_id=target and employee=auth.uid() and ended_at is null;
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'attendance.'||operation,item);
end $$;
revoke all on function public.global_attendance_access(uuid), public.global_my_attendance(uuid),
  public.global_record_attendance(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_attendance_access(uuid), public.global_my_attendance(uuid),
  public.global_record_attendance(uuid,uuid,text) to authenticated;

create or replace function global_private.delegation_module(capability text) returns text language sql immutable set search_path='' as $$
  select case capability when 'crm.assigned' then 'M09' when 'crm.unit_view' then 'M09' when 'assistant.use' then 'M27' when 'attendance.record' then 'M21' end
$$;

create or replace function public.global_delegation_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.allowed(target,'M04','staff.delegate') then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'options',(select coalesce(jsonb_agg(p),'[]'::jsonb) from unnest(array['crm.assigned','crm.unit_view','assistant.use','attendance.record']) p
      where global_private.allowed(target,global_private.delegation_module(p),p)),
    'employees',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',p.display_name) order by p.display_name,m.person_id),'[]'::jsonb)
      from public.memberships m left join global_private.account_profiles p on p.person_id=m.person_id where m.org_id=target and m.active
      and m.person_id<>auth.uid() and not exists(select 1 from public.executive_assignments where person_id=m.person_id and active)),
    'issued',(select coalesce(jsonb_agg(jsonb_build_object('employee',d.person_id,'permission',d.permission,'expiry',g.expires_at)
      order by g.expires_at,d.person_id),'[]'::jsonb) from global_private.operational_delegations d join public.permission_grants g using(org_id,person_id,permission)
      where d.org_id=target and d.issuer=auth.uid() and not exists(select 1 from public.executive_assignments where person_id=d.person_id and active))
  );
end $$;

commit;
