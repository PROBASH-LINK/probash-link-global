begin;

-- An assignment to a department also identifies its parent branch.
alter table public.memberships
  add column unit_id uuid,
  add column placement_revision integer not null default 0,
  add foreign key (org_id, unit_id) references global_private.organization_units(org_id, id);
create index membership_units on public.memberships(org_id, unit_id) where unit_id is not null;

create function global_private.guard_assigned_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.active and not new.active and exists (
    select 1 from public.memberships where org_id = old.org_id and unit_id = old.id and active
  ) then raise exception 'Move assigned staff before archiving this unit' using errcode = '23514'; end if;
  return new;
end $$;
create trigger protect_assigned_unit before update of active on global_private.organization_units
  for each row execute function global_private.guard_assigned_unit();
revoke all on function global_private.guard_assigned_unit() from public, anon, authenticated;

create function public.global_place_employee(target uuid, employee uuid, destination uuid, expected integer)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  if employee=auth.uid() or not global_private.allowed(target,'M04','staff.place') then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,16));
  select * into m from public.memberships where org_id=target and person_id=employee and active for update;
  if not found or exists (select 1 from public.executive_assignments where person_id=employee and active)
    then raise insufficient_privilege; end if;
  if destination is not null and not exists (
    select 1 from global_private.organization_units where org_id=target and id=destination and active
  ) then raise insufficient_privilege; end if;
  if expected is null or expected<0 then raise exception 'Invalid revision' using errcode='22023'; end if;
  if m.unit_id is not distinct from destination and m.placement_revision in (expected, expected::bigint+1) then return; end if;
  if m.placement_revision<>expected then raise exception 'Placement changed' using errcode='40001'; end if;
  update public.memberships set unit_id=destination, placement_revision=placement_revision+1
    where org_id=target and person_id=employee;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.placement_changed',employee);
end $$;

create function public.global_placement_desk(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not global_private.allowed(target,'M04','staff.place') then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'employees', coalesce((select jsonb_agg(jsonb_build_object(
      'id',m.person_id,'name',p.display_name,'designation',m.designation,'unit',m.unit_id,'revision',m.placement_revision
    ) order by p.display_name,m.person_id) from public.memberships m
    left join global_private.account_profiles p on p.person_id=m.person_id
    where m.org_id=target and m.active and m.person_id<>auth.uid() and not exists (
      select 1 from public.executive_assignments e where e.person_id=m.person_id and e.active
    )), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',concat_ws(' / ',b.name,u.name))
      order by coalesce(b.name,u.name),u.parent_id nulls first,u.name,u.id)
      from global_private.organization_units u left join global_private.organization_units b
        on (b.org_id,b.id)=(u.org_id,u.parent_id)
      where u.org_id=target and u.active and (b.id is null or b.active)), '[]'::jsonb)
  );
end $$;

create or replace function public.global_workspace_access(target uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('orders', public.global_order_access(target), 'cases', public.global_case_access(target),
    'finance', public.global_finance_access(target), 'processing', public.global_processing_access(target),
    'crm', public.global_crm_access(target), 'hiring', public.global_hiring_access(target), 'structure', public.global_structure_access(target),
    'placement',global_private.allowed(target,'M04','staff.place'),
    'unitName',(select concat_ws(' / ',b.name,u.name) from public.memberships m
      join public.organizations o on o.id=m.org_id and o.active
      join global_private.organization_units u on (u.org_id,u.id)=(m.org_id,m.unit_id) and u.active
      left join global_private.organization_units b on (b.org_id,b.id)=(u.org_id,u.parent_id)
      where m.org_id=target and m.person_id=auth.uid() and m.active and global_private.verified() and (b.id is null or b.active)))
$$;
revoke all on function public.global_place_employee(uuid,uuid,uuid,integer),public.global_placement_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_place_employee(uuid,uuid,uuid,integer),public.global_placement_desk(uuid) to authenticated;
commit;
