begin;

create index activity_log_org_recent on public.activity_log(org_id,id desc);

create function public.global_organization_audit_access(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(global_private.provision_executive(target,'M28') or
    ((auth.jwt()->>'aal')='aal2' and global_private.allowed(target,'M28','audit.view')),false)
$$;

create function public.global_organization_audit(target uuid,from_day date,last_day date,event_filter text,
 resource_filter uuid,before_id bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.global_organization_audit_access(target) then raise insufficient_privilege;end if;
 if from_day is null or last_day is null or not isfinite(from_day) or not isfinite(last_day)
  or last_day<from_day or last_day-from_day>92 or (before_id is not null and before_id<1)
  or (event_filter is not null and event_filter !~ '^[a-z][a-z0-9_.]{1,79}$') then
  raise invalid_parameter_value;
 end if;
 return (with matching as (
   select a.id,a.recorded_at,a.event,a.actor,a.resource from public.activity_log a where a.org_id=target
   and a.recorded_at>=from_day::timestamp at time zone 'UTC'
   and a.recorded_at<(last_day+1)::timestamp at time zone 'UTC'
   and (event_filter is null or a.event=event_filter)
   and (resource_filter is null or a.resource=resource_filter) and (before_id is null or a.id<before_id)
   order by a.id desc limit 51
  ), page as (select * from matching order by id desc limit 50)
  select jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object('id',id::text,'date',recorded_at,'event',event,'actor',actor,'resource',resource)
   order by id desc),'[]'),'next',case when (select count(*) from matching)>50 then min(id)::text end) from page);
end $$;

revoke all on function public.global_organization_audit_access(uuid),public.global_organization_audit(uuid,date,date,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.global_organization_audit_access(uuid),public.global_organization_audit(uuid,date,date,text,uuid,bigint) to authenticated;
commit;
