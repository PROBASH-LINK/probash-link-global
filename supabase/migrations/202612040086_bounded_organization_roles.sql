begin;
create table global_private.organization_roles (
 id uuid primary key, org_id uuid not null, employee uuid not null, issuer uuid not null references auth.users,
 base text not null check(base in('Organization Admin','Manager','Officer','Staff','Business Partner','Representative','Client')),
 permissions text[] not null, authority_ref text not null check(length(authority_ref) between 4 and 180),
 issued_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null, revoked_at timestamptz, revoke_ref text,
 foreign key(org_id,employee) references public.memberships,check(employee<>issuer)
);
create index organization_roles_by_member on global_private.organization_roles(org_id,employee,expires_at);
alter table global_private.organization_roles enable row level security;
revoke all on global_private.organization_roles from public,anon,authenticated;
alter table global_private.operational_delegations add column role_assignment uuid references global_private.organization_roles;
create function public.global_role_assign(target uuid,person uuid,attempt uuid,role_name text,scopes text[],until_at timestamptz,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare old global_private.organization_roles; p text; selected text[];
begin
 if not global_private.allowed(target,'M04','staff.delegate') or (auth.jwt()->>'aal') is distinct from 'aal2' or auth.uid()=person
 or exists(select from public.executive_assignments where person_id=person and active) then raise insufficient_privilege;end if;
 perform 1 from public.memberships where org_id=target and person_id=person and active for update;
 if not found then raise insufficient_privilege;end if;
 if scopes is null or cardinality(scopes)>12 or array_position(scopes,null) is not null then raise check_violation;end if;
 select coalesce(array_agg(distinct cap order by cap),'{}') into selected from unnest(scopes) c(cap);
 select * into old from global_private.organization_roles where id=attempt;
 if found then
  if (old.org_id,old.employee,old.issuer,old.base,old.permissions,old.expires_at,old.authority_ref) is not distinct from
  (target,person,auth.uid(),role_name,selected,until_at,trim(proof)) and old.revoked_at is null then return;end if;raise unique_violation;
 end if;
 if until_at is null or not isfinite(until_at) or until_at<=now() or exists(select from public.permission_grants where org_id=target and person_id=auth.uid()
 and permission='staff.delegate' and expires_at<until_at) or exists(select from public.entitlements where org_id=target and module='M04' and ends_at<until_at)
 then raise insufficient_privilege;end if;
 if exists(select from global_private.organization_roles where org_id=target and employee=person and base=role_name and revoked_at is null and expires_at>now())
 then raise check_violation;end if;
 insert into global_private.organization_roles(id,org_id,employee,issuer,base,permissions,authority_ref,expires_at) values(attempt,target,person,auth.uid(),role_name,selected,trim(proof),until_at);
 foreach p in array selected loop
  if exists(select from public.permission_grants where org_id=target and person_id=person and permission=p) then raise unique_violation;end if;
  perform public.global_delegate_scope(target,person,p,until_at);
  update global_private.operational_delegations set role_assignment=attempt where org_id=target and person_id=person and permission=p and issuer=auth.uid();
 end loop;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.role_assigned',attempt);
end $$;
create function public.global_role_revoke(target uuid,item uuid,proof text) returns void language plpgsql security definer set search_path='' as $$
declare r global_private.organization_roles; p text;
begin
 if not global_private.allowed(target,'M04','staff.delegate') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege;end if;
 select * into r from global_private.organization_roles where id=item and org_id=target and issuer=auth.uid();
 if not found or exists(select from public.executive_assignments where person_id=r.employee and active) then raise insufficient_privilege;end if;
 perform 1 from public.memberships where org_id=target and person_id=r.employee for update;
 select * into strict r from global_private.organization_roles where id=item for update;
 if r.revoked_at is not null then
  if r.revoke_ref=trim(proof) then return;end if;raise check_violation;
 end if;
 if proof is null or length(trim(proof)) not between 4 and 180 then raise check_violation;end if;
 for p in select permission from global_private.operational_delegations where org_id=target and person_id=r.employee and role_assignment=item and issuer=auth.uid() loop
  perform public.global_revoke_scope(target,r.employee,p);
 end loop;
 update global_private.organization_roles set revoked_at=clock_timestamp(),revoke_ref=trim(proof) where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.role_revoked',item);
end $$;
create function public.global_role_receipts(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'employee',r.employee,'mine',r.employee=auth.uid(),'base',r.base,'expires',r.expires_at,
 'state',case when r.revoked_at is not null then 'revoked' when r.expires_at<=now() then 'expired' else 'assigned' end,
 'permissions',r.permissions,'effective',(select coalesce(jsonb_agg(d.permission order by d.permission),'[]') from global_private.operational_delegations d
 join public.permission_grants g using(org_id,person_id,permission) join public.entitlements e on e.org_id=d.org_id and e.module=global_private.delegation_module(d.permission)
 where d.role_assignment=r.id and r.revoked_at is null and now()<r.expires_at and e.starts_at<=now() and (e.ends_at is null or now()<e.ends_at)
 and (g.expires_at is null or now()<g.expires_at) and exists(select from public.memberships m where m.org_id=d.org_id and m.person_id=d.person_id and m.active)),
 'revoke',r.issuer=auth.uid() and r.revoked_at is null and global_private.allowed(target,'M04','staff.delegate')) order by r.issued_at desc),'[]')
 from global_private.organization_roles r where r.org_id=target and global_private.verified() and exists(select from public.memberships m join public.organizations o on o.id=m.org_id and o.active where m.org_id=target and m.person_id=auth.uid() and m.active)
 and (r.employee=auth.uid() or (r.issuer=auth.uid() and global_private.allowed(target,'M04','staff.delegate')))
$$;
revoke all on function public.global_role_assign(uuid,uuid,uuid,text,text[],timestamptz,text),public.global_role_revoke(uuid,uuid,text),public.global_role_receipts(uuid) from public,anon,authenticated;
grant execute on function public.global_role_assign(uuid,uuid,uuid,text,text[],timestamptz,text),public.global_role_revoke(uuid,uuid,text),public.global_role_receipts(uuid) to authenticated;
commit;
