begin;

create table global_private.operational_delegations (
  org_id uuid not null, person_id uuid not null, permission text not null,
  issuer uuid not null references auth.users, issued_at timestamptz not null default now(),
  primary key(org_id,person_id,permission),
  foreign key(org_id,person_id,permission) references public.permission_grants(org_id,person_id,permission) on delete cascade
);
alter table global_private.operational_delegations enable row level security;
revoke all on global_private.operational_delegations from public,anon,authenticated;

create function global_private.delegation_module(capability text) returns text language sql immutable set search_path='' as $$
  select case capability when 'crm.assigned' then 'M09' when 'crm.unit_view' then 'M09' when 'assistant.use' then 'M27' end
$$;
create function public.global_delegate_scope(target uuid,employee uuid,capability text,valid_until timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare domain text:=global_private.delegation_module(capability); old public.permission_grants;
begin
  if domain is null or employee=auth.uid() or not global_private.allowed(target,'M04','staff.delegate')
    or not global_private.allowed(target,domain,capability) then raise insufficient_privilege; end if;
  perform 1 from public.memberships m where m.org_id=target and m.person_id=employee and m.active for update;
  if not found or exists(select 1 from public.executive_assignments where person_id=employee and active) then raise insufficient_privilege; end if;
  if valid_until is null or not isfinite(valid_until) or valid_until<=now() then raise exception 'Future expiry required' using errcode='22023'; end if;
  if exists(select 1 from public.permission_grants where org_id=target and person_id=auth.uid()
      and permission in ('staff.delegate',capability) and expires_at<valid_until)
    or exists(select 1 from public.entitlements where org_id=target and module in ('M04',domain) and ends_at<valid_until)
    then raise insufficient_privilege; end if;
  select * into old from public.permission_grants where org_id=target and person_id=employee and permission=capability for update;
  if found then
    if old.expires_at=valid_until and exists(select 1 from global_private.operational_delegations where org_id=target
      and person_id=employee and permission=capability and issuer=auth.uid()) then return; end if;
    raise exception 'Existing scope must be reviewed' using errcode='23505';
  end if;
  insert into public.permission_grants(org_id,person_id,permission,expires_at) values(target,employee,capability,valid_until);
  insert into global_private.operational_delegations(org_id,person_id,permission,issuer) values(target,employee,capability,auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.delegated.'||capability,employee);
end $$;
create function public.global_revoke_scope(target uuid,employee uuid,capability text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not global_private.allowed(target,'M04','staff.delegate') or employee=auth.uid()
    or exists(select 1 from public.executive_assignments where person_id=employee and active) then raise insufficient_privilege; end if;
  perform 1 from public.memberships where org_id=target and person_id=employee for update;
  delete from public.permission_grants g using global_private.operational_delegations d
    where (g.org_id,g.person_id,g.permission)=(d.org_id,d.person_id,d.permission) and d.org_id=target
      and d.person_id=employee and d.permission=capability and d.issuer=auth.uid();
  if not found then raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.revoked.'||capability,employee);
end $$;

create function public.global_delegation_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.allowed(target,'M04','staff.delegate') then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'options',(select coalesce(jsonb_agg(p),'[]'::jsonb) from unnest(array['crm.assigned','crm.unit_view','assistant.use']) p
      where global_private.allowed(target,global_private.delegation_module(p),p)),
    'employees',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',p.display_name) order by p.display_name,m.person_id),'[]'::jsonb)
      from public.memberships m left join global_private.account_profiles p on p.person_id=m.person_id where m.org_id=target and m.active
      and m.person_id<>auth.uid() and not exists(select 1 from public.executive_assignments where person_id=m.person_id and active)),
    'issued',(select coalesce(jsonb_agg(jsonb_build_object('employee',d.person_id,'permission',d.permission,'expiry',g.expires_at)
      order by g.expires_at,d.person_id),'[]'::jsonb) from global_private.operational_delegations d join public.permission_grants g using(org_id,person_id,permission)
      where d.org_id=target and d.issuer=auth.uid() and not exists(select 1 from public.executive_assignments where person_id=d.person_id and active))
  );
end $$;
revoke all on function global_private.delegation_module(text),public.global_delegate_scope(uuid,uuid,text,timestamptz),
  public.global_revoke_scope(uuid,uuid,text),public.global_delegation_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_delegate_scope(uuid,uuid,text,timestamptz),public.global_revoke_scope(uuid,uuid,text),public.global_delegation_desk(uuid) to authenticated;
create function public.global_delegation_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M04','staff.delegate')
$$;
revoke all on function public.global_delegation_access(uuid) from public,anon,authenticated;
grant execute on function public.global_delegation_access(uuid) to authenticated;
commit;
