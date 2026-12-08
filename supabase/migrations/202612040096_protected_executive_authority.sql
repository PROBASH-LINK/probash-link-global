begin;

-- Both offices have the same authority checks. Tenant grants never substitute for executive MFA.
create or replace function global_private.allowed(target uuid, domain text, capability text)
returns boolean language sql stable security definer set search_path='' as $$
 select global_private.verified() and strpos(capability,':')=0
 and (coalesce(auth.jwt()->>'aal'='aal2',false) or not exists(
   select from public.executive_assignments e where e.person_id=auth.uid()
 ))
 and (
   exists(select from public.memberships m join public.organizations o on o.id=m.org_id
     join public.entitlements e on e.org_id=m.org_id and e.module=domain
     join public.permission_grants p on (p.org_id,p.person_id)=(m.org_id,m.person_id)
     where m.org_id=target and m.person_id=auth.uid() and o.active and m.active
       and p.permission in (capability,domain||':'||capability)
       and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
       and (p.expires_at is null or p.expires_at>now()))
   or exists(select from global_private.executive_operating_grants(target) g
      where g.module=domain and g.capability=allowed.capability)
 )
$$;

-- Guard the canonical rows even when an ordinary operation uses a privileged database function.
create function global_private.guard_executive_tenant_authority() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' then
   if exists(select from public.executive_assignments e where e.person_id=old.person_id) then
     raise insufficient_privilege;
   end if;
   if tg_op='DELETE' then return old; end if;
 end if;
 if exists(select from public.executive_assignments e where e.person_id=new.person_id) then
   raise insufficient_privilege;
 end if;
 return new;
end $$;

create trigger protect_executive_membership before insert or update or delete on public.memberships
for each row execute function global_private.guard_executive_tenant_authority();

create trigger protect_executive_permission before insert or update or delete on public.permission_grants
for each row execute function global_private.guard_executive_tenant_authority();

create function global_private.guard_executive_staff_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='pending' and exists(
   select from public.executive_assignments e join auth.users u on u.id=e.person_id
     where lower(trim(u.email))=lower(trim(new.email))
 ) then raise insufficient_privilege; end if;
 if new.status in ('pending','accepted') and new.issued_as='organization' and exists(
   select from public.executive_assignments e where e.person_id=new.issuer
 ) then raise insufficient_privilege; end if;
 return new;
end $$;

create trigger protect_executive_staff_invitation before insert or update of email,status,issuer,issued_as on public.staff_invitations
for each row execute function global_private.guard_executive_staff_invitation();

-- Retain the operator-only initial bootstrap and hold subsequent office changes for corporate recovery.
create function global_private.guard_executive_office_change() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
   if new is not distinct from old then return new; end if;
 end if;
 raise insufficient_privilege;
end $$;

create trigger protect_executive_office before update or delete on public.executive_assignments
for each row execute function global_private.guard_executive_office_change();

revoke all on function global_private.guard_executive_tenant_authority(),
 global_private.guard_executive_staff_invitation(),global_private.guard_executive_office_change()
from public,anon,authenticated;

do $$begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke insert,update,delete,truncate,trigger on public.executive_assignments,
     public.governance_changes,global_private.executive_operating_requests from service_role;
   revoke all on function global_private.guard_executive_tenant_authority(),
     global_private.guard_executive_staff_invitation(),global_private.guard_executive_office_change()
   from service_role;
 end if;
end $$;

commit;
