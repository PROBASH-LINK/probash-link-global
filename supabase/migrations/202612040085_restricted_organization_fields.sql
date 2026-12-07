begin;
create function global_private.editable_unit_name(target uuid,unit uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M03','unit.rename') and exists(
  select from public.memberships m join global_private.organization_units home on home.org_id=m.org_id and home.id=m.unit_id and home.active
  join global_private.organization_units u on u.org_id=home.org_id and u.active and (u.id=home.id or (home.kind='branch' and u.parent_id=home.id))
  where m.org_id=target and m.person_id=auth.uid() and m.active and u.id=unit)
$$;
create function public.global_unit_name_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.memberships m where m.org_id=target and m.person_id=auth.uid() and global_private.editable_unit_name(target,m.unit_id))
$$;
create function public.global_unit_name_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.global_unit_name_access(target) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'kind',u.kind,'revision',u.revision) order by u.kind,u.name),'[]')
 from global_private.organization_units u where u.org_id=target and global_private.editable_unit_name(target,u.id));
end $$;
create function public.global_unit_name_change(target uuid,unit uuid,expected integer,label text) returns void language plpgsql security definer set search_path='' as $$
declare u global_private.organization_units;
begin
 if label is null or length(trim(label)) not between 2 and 120 or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text,16));
 perform 1 from public.memberships where org_id=target and person_id=auth.uid() and active for share;
 if not found or not global_private.editable_unit_name(target,unit) then raise insufficient_privilege;end if;
 select * into u from global_private.organization_units where id=unit and org_id=target and active for update;
 if not found then raise insufficient_privilege;end if;
 if expected is distinct from u.revision then raise serialization_failure;end if;
 if u.name=trim(label) then return;end if;
 update global_private.organization_units set name=trim(label),revision=revision+1 where id=unit;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'organization.'||u.kind||'.renamed',unit);
end $$;
revoke all on function global_private.editable_unit_name(uuid,uuid),public.global_unit_name_access(uuid),public.global_unit_name_desk(uuid),public.global_unit_name_change(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.global_unit_name_access(uuid),public.global_unit_name_desk(uuid),public.global_unit_name_change(uuid,uuid,integer,text) to authenticated;
commit;
