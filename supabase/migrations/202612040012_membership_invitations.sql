begin;
create table public.staff_invitations (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 email text not null check(length(email) between 3 and 254),designation text not null check(length(designation) between 2 and 100),
 capability text not null check(capability in ('membership.only','crm.assigned')), issuer uuid not null references auth.users,
 issued_as text not null check(issued_as in ('executive','organization')),
 issued_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '7 days',
 status text not null default 'pending' check(status in('pending','accepted','expired','revoked')), recipient uuid references auth.users,
 check(issuer<>recipient),check((recipient is not null)=(status='accepted'))
);
create unique index current_staff_invite on public.staff_invitations(org_id,email) where status='pending';
alter table public.staff_invitations enable row level security;
revoke all on public.staff_invitations from public,anon,authenticated;
create function global_private.staff_authority(person uuid,target uuid,issued_as text,cap text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.organizations o on o.id=target and o.active where u.id=person and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
 and case issued_as when 'executive' then exists(select 1 from public.executive_assignments e where e.person_id=person and e.active)
 else exists(select 1 from public.memberships m join public.permission_grants p using(org_id,person_id) join public.entitlements ent on ent.org_id=m.org_id and ent.module='M04'
 where m.person_id=person and m.org_id=target and m.active and p.permission='staff.invite' and (p.expires_at is null or p.expires_at>now()) and ent.starts_at<=now() and (ent.ends_at is null or ent.ends_at>now())) end
 and (cap='membership.only' or exists(select 1 from public.entitlements e where e.org_id=target and e.module='M09' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())))
 and (cap='membership.only' or issued_as='executive' or exists(select 1 from public.permission_grants p where p.org_id=target and p.person_id=person and p.permission='crm.delegate' and (p.expires_at is null or p.expires_at>now()))) $$;
revoke all on function global_private.staff_authority(uuid,uuid,text,text) from public,anon,authenticated;
create function public.global_staff_invite(target uuid,address text,job_title text,cap text) returns uuid language plpgsql security definer set search_path='' as $$
declare scope text:=case when coalesce(global_private.executive(),false) then 'executive' else 'organization' end; invited text:=lower(trim(address)); saved uuid;
begin
 if not global_private.verified() or not global_private.staff_authority(auth.uid(),target,scope,cap) or cap not in('membership.only','crm.assigned') then raise insufficient_privilege;end if;
 if invited !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or exists(select 1 from auth.users u where u.id=auth.uid() and lower(u.email)=invited) then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||invited,4));
 update public.staff_invitations set status='expired' where org_id=target and email=invited and status='pending' and expires_at<=now();
 select id into saved from public.staff_invitations where org_id=target and email=invited and issuer=auth.uid() and status='pending' and capability=cap and designation=trim(job_title);
 if saved is not null then return saved;end if;
 insert into public.staff_invitations(org_id,email,designation,capability,issuer,issued_as) values(target,invited,trim(job_title),cap,auth.uid(),scope) returning id into saved;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.invited',saved);return saved;
end $$;
create function public.global_staff_accept(invitation uuid) returns void language plpgsql security definer set search_path='' as $$
declare i public.staff_invitations;
begin
 if not global_private.verified() then raise insufficient_privilege;end if;
 select * into i from public.staff_invitations where id=invitation for update;
 if i.id is null or i.status<>'pending' or i.expires_at<=now() or i.issuer=auth.uid() or not exists(select 1 from auth.users where id=auth.uid() and lower(email)=i.email) or not global_private.staff_authority(i.issuer,i.org_id,i.issued_as,i.capability) then raise insufficient_privilege;end if;
 insert into public.memberships(org_id,person_id,designation,active) values(i.org_id,auth.uid(),i.designation,true);
 if i.capability<>'membership.only' then insert into public.permission_grants(org_id,person_id,permission) values(i.org_id,auth.uid(),i.capability);end if;
 update public.staff_invitations set status='accepted',recipient=auth.uid() where id=i.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),i.org_id,'staff.accepted',i.id);
end $$;
create function public.global_staff_revoke(target uuid,invitation uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not(coalesce(global_private.executive(),false) or global_private.allowed(target,'M04','staff.invite')) then raise insufficient_privilege;end if;
 update public.staff_invitations set status='revoked' where id=invitation and org_id=target and status='pending' and (issuer=auth.uid() or coalesce(global_private.executive(),false));
 if not found then raise insufficient_privilege;end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.invitation_revoked',invitation);
end $$;
create function public.global_staff_desk() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('organizations',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.display_name) order by o.display_name) from public.organizations o where o.active and (coalesce(global_private.executive(),false) or global_private.allowed(o.id,'M04','staff.invite'))),'[]'::jsonb),
 'invites',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'org',o.display_name,'orgId',o.id,'designation',i.designation,'capability',i.capability,'expires',i.expires_at,'recipient',lower(u.email)=i.email,'revoke',i.issuer=auth.uid() or coalesce(global_private.executive(),false)) order by i.issued_at desc)
 from public.staff_invitations i join public.organizations o on o.id=i.org_id join auth.users u on u.id=auth.uid()
 where global_private.verified() and i.status='pending' and i.expires_at>now() and (lower(u.email)=i.email or (i.issuer=auth.uid() and global_private.allowed(o.id,'M04','staff.invite')) or coalesce(global_private.executive(),false))),'[]'::jsonb)) $$;
revoke all on function public.global_staff_invite(uuid,text,text,text),public.global_staff_accept(uuid),public.global_staff_revoke(uuid,uuid),public.global_staff_desk() from public,anon,authenticated;
grant execute on function public.global_staff_invite(uuid,text,text,text),public.global_staff_accept(uuid),public.global_staff_revoke(uuid,uuid),public.global_staff_desk() to authenticated;
commit;