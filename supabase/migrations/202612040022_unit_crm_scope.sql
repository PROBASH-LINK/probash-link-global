begin;

-- Preserve the assignment location as it stood when an enquiry reached its handler.
alter table public.crm_leads add column assigned_unit uuid,
  add foreign key(org_id,assigned_unit) references global_private.organization_units(org_id,id);
create index crm_leads_unit on public.crm_leads(org_id,assigned_unit) where assigned_unit is not null;
create function global_private.capture_crm_unit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select u.id into new.assigned_unit from public.memberships m join global_private.organization_units u
    on (u.org_id,u.id)=(m.org_id,m.unit_id) and u.active
    where m.org_id=new.org_id and m.person_id=new.assignee and m.active;
  return new;
end $$;
create trigger capture_crm_unit before insert or update of assignee on public.crm_leads
  for each row execute function global_private.capture_crm_unit();

create function public.global_unit_crm_access(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select global_private.allowed(target,'M09','crm.unit_view') and exists(
    select 1 from public.memberships m join global_private.organization_units u
    on (u.org_id,u.id)=(m.org_id,m.unit_id) and u.active where m.org_id=target and m.person_id=auth.uid() and m.active)
$$;
create function public.global_unit_crm_summary(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_unit_crm_access(target) then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name',q.name,'status',q.status,'count',q.total)
    order by q.name,q.status) from (
      select u.id,u.name,l.status,count(*) total from public.memberships m
      join global_private.organization_units u on u.org_id=m.org_id and (u.id=m.unit_id or u.parent_id=m.unit_id)
      join public.crm_leads l on (l.org_id,l.assigned_unit)=(u.org_id,u.id)
      where m.org_id=target and m.person_id=auth.uid() and m.active and u.active group by u.id,u.name,l.status
    ) q), '[]'::jsonb);
end $$;
create or replace function public.global_crm_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M09','crm.intake') or global_private.allowed(target,'M09','crm.assigned')
    or public.global_unit_crm_access(target)
$$;
revoke all on function global_private.capture_crm_unit(),public.global_unit_crm_access(uuid),public.global_unit_crm_summary(uuid) from public,anon,authenticated;
grant execute on function public.global_unit_crm_access(uuid),public.global_unit_crm_summary(uuid) to authenticated;
commit;
