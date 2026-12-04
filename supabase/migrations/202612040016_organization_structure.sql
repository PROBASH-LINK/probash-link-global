begin;
create table global_private.organization_units (
  id uuid primary key, org_id uuid not null references public.organizations(id),
  kind text not null check(kind in ('branch','department')), parent_id uuid,
  name text not null check(length(trim(name)) between 2 and 120),
  active boolean not null default true, revision integer not null default 1,
  unique(org_id,id), foreign key(org_id,parent_id) references global_private.organization_units(org_id,id),
  check ((kind='branch')=(parent_id is null)), check(parent_id is distinct from id)
);
create unique index branch_name_in_org on global_private.organization_units(org_id,lower(name)) where kind='branch' and active;
create unique index department_name_in_branch on global_private.organization_units(org_id,parent_id,lower(name)) where kind='department' and active;
alter table global_private.organization_units enable row level security;
revoke all on global_private.organization_units from public,anon,authenticated;
create function public.global_structure_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M03','organization.structure')
$$;
create function public.global_structure_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_structure_access(target) then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'parent',parent_id,'name',name,'active',active,'revision',revision)
    order by kind,name,id) from global_private.organization_units where org_id=target),'[]'::jsonb);
end $$;
create function public.global_structure_change(target uuid,unit uuid,operation text,label text,parent uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare old global_private.organization_units; title text:=nullif(trim(label),''); unit_kind text; event_name text;
begin
  if not public.global_structure_access(target) then raise insufficient_privilege; end if;
  if unit is null then raise exception 'Missing unit reference'; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,16));
  select * into old from global_private.organization_units where org_id=target and id=unit;
  if operation in ('branch','department') then
    if old.id is not null and old.kind=operation and old.name=title and old.parent_id is not distinct from parent and old.active and old.revision=1 then return; end if;
    if old.id is not null or expected is distinct from 0 or title is null then raise exception 'Unit conflict' using errcode='40001'; end if;
    if operation='department' and not exists(select 1 from global_private.organization_units where org_id=target and id=parent and active and kind='branch') then raise insufficient_privilege; end if;
    if operation='branch' and parent is not null then raise exception 'Invalid parent'; end if;
    insert into global_private.organization_units(id,org_id,kind,parent_id,name) values(unit,target,operation,parent,title);
    unit_kind:=operation; event_name:='created';
  else
    if old.id is null then raise insufficient_privilege; end if;
    if expected is distinct from old.revision or not old.active then raise exception 'Unit changed' using errcode='40001'; end if;
    unit_kind:=old.kind;
    if operation='rename' and title is not null then
      update global_private.organization_units set name=title,revision=revision+1 where id=unit; event_name:='renamed';
    elsif operation='archive' then
      if exists(select 1 from global_private.organization_units where org_id=target and parent_id=unit and active) then raise exception 'Archive active departments first'; end if;
      update global_private.organization_units set active=false,revision=revision+1 where id=unit; event_name:='archived';
    else raise exception 'Invalid action'; end if;
  end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'organization.'||unit_kind||'.'||event_name,unit);
end $$;
create or replace function public.global_workspace_access(target uuid) returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('orders',public.global_order_access(target),'cases',public.global_case_access(target),
    'finance',public.global_finance_access(target),'processing',public.global_processing_access(target),
    'crm',public.global_crm_access(target),'hiring',public.global_hiring_access(target),'structure',public.global_structure_access(target))
$$;
revoke all on function public.global_structure_access(uuid),public.global_structure_desk(uuid),public.global_structure_change(uuid,uuid,text,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.global_structure_access(uuid),public.global_structure_desk(uuid),public.global_structure_change(uuid,uuid,text,text,uuid,integer) to authenticated;
commit;
