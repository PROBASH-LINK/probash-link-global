begin;
create function public.global_subscription_usage(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare files bigint; bytes numeric;
begin
  if not coalesce(public.global_subscription_access(target),false)
    or not exists(select 1 from public.organizations where id=target and active) then
    raise insufficient_privilege;
  end if;
  if to_regclass('storage.objects') is not null then
    select count(*),case when count(*)=count(known_size) then coalesce(sum(known_size),0) end into files,bytes
    from (
      select case when o.metadata->>'size' ~ '^[0-9]{1,20}$'
        then (o.metadata->>'size')::numeric end as known_size
      from public.applications a join storage.objects o
        on o.bucket_id='global-private-applications'
        and split_part(o.name,'/',1)=a.applicant_id::text
        and split_part(o.name,'/',2)=a.id::text
      where a.org_id=target and split_part(o.name,'/',3)<>'' and array_length(string_to_array(o.name,'/'),1)=3
    ) linked;
  end if;
  return jsonb_build_object(
    'seats',(select count(*) from public.memberships where org_id=target and active),
    'branches',(select count(*) from global_private.organization_units where org_id=target and kind='branch' and active),
    'files',files,'bytes',bytes::text
  );
end $$;
revoke all on function public.global_subscription_usage(uuid) from public,anon,authenticated;
grant execute on function public.global_subscription_usage(uuid) to authenticated;
commit;
