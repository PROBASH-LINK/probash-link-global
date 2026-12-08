begin;

create table global_private.staff_designations (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 title text not null check(length(title) between 2 and 100), archived_at timestamptz, unique(org_id,id)
);
create unique index staff_designation_title on global_private.staff_designations(org_id,lower(title)) where archived_at is null;
create table global_private.staff_role_templates (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
 title text not null check(length(title) between 2 and 100),
 base text not null check(base in ('Organization Admin','Manager','Officer','Staff','Business Partner','Representative','Client')),
 scopes text[] not null, archived_at timestamptz, unique(org_id,id)
);
create unique index staff_template_title on global_private.staff_role_templates(org_id,lower(title)) where archived_at is null;
create table global_private.staff_provisioned_grants (
 id uuid primary key default gen_random_uuid(), org_id uuid not null, employee uuid not null,
 module text not null, permission text not null, template uuid, batch uuid not null,
 issuer uuid not null references auth.users, issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null, proof text not null check(length(proof) between 4 and 180),
 revoked_at timestamptz, revoked_by uuid references auth.users, revoke_ref text,
 foreign key(org_id,employee) references public.memberships, foreign key(org_id,template) references global_private.staff_role_templates(org_id,id),
 unique(org_id,batch,permission), check(employee<>issuer), check((revoked_at is null)=(revoked_by is null))
);
create table global_private.staff_permission_proposals (
 id uuid primary key, org_id uuid not null, employee uuid not null,
 template uuid, capability text, expires_at timestamptz not null, proof text not null check(length(proof) between 4 and 180),
 proposer uuid not null references auth.users, created_at timestamptz not null default clock_timestamp(),
 deadline timestamptz not null default clock_timestamp()+interval '1 day',
 reviewer uuid references auth.users, reviewed_at timestamptz, decision text check(decision in ('approved','declined')),
 foreign key(org_id,employee) references public.memberships, foreign key(org_id,template) references global_private.staff_role_templates(org_id,id),
 check(proposer<>reviewer),check((reviewer is null)=(reviewed_at is null)),check((reviewer is null)=(decision is null)),
 check((template is null)<>(capability is null))
);
create index staff_permission_proposals_org on global_private.staff_permission_proposals(org_id,deadline) where reviewed_at is null;
alter table global_private.staff_permission_proposals enable row level security;
revoke all on global_private.staff_permission_proposals from public,anon,authenticated;
create unique index staff_provisioned_active_scope on global_private.staff_provisioned_grants(org_id,employee,permission) where revoked_at is null;
alter table global_private.staff_designations enable row level security;
alter table global_private.staff_role_templates enable row level security;
alter table global_private.staff_provisioned_grants enable row level security;
revoke all on global_private.staff_designations,global_private.staff_role_templates,global_private.staff_provisioned_grants from public,anon,authenticated;
alter table public.memberships add column designation_id uuid,
 add foreign key(org_id,designation_id) references global_private.staff_designations(org_id,id);
alter table public.staff_invitations add column designation_id uuid, add column unit_id uuid,
 add foreign key(org_id,designation_id) references global_private.staff_designations(org_id,id),
 add foreign key(org_id,unit_id) references global_private.organization_units(org_id,id);

-- This list contains existing operational capabilities with unambiguous module bindings.
-- Multi-purpose legacy keys (stage.record, order.fulfil) are intentionally absent.
create function global_private.provision_permissions() returns table(module text,capability text)
language sql immutable set search_path='' as $$
 values ('M03','organization.structure'),('M03','unit.rename'),
 ('M04','staff.invite'),('M04','staff.place'),('M04','staff.delegate'),
 ('M05','subscription.request'),('M06','agreement.sign'),
 ('M08','crm.route'),('M09','crm.assigned'),('M09','crm.intake'),('M09','crm.unit_view'),
 ('M10','recruitment.review'),('M10','recruitment.intake'),('M10','demand.manage'),('M10','demand.verify'),
 ('M14','processing.send'),('M14','processing.receive'),('M17','receiving.accept'),
 ('M19','case.manage'),('M19','case.close'),
 ('M20','finance.enter'),('M20','finance.approve'),('M20','finance.reconcile'),
 ('M21','careers.request'),('M21','careers.publish'),('M21','careers.review'),('M21','careers.approve'),('M21','careers.onboard'),
 ('M21','attendance.record'),('M21','training.learn'),('M21','training.manage'),('M21','work.submit'),
 ('M21','shift.manage'),('M21','timesheet.review'),('M21','terms.self'),('M21','terms.prepare'),
 ('M22','dispute.resolve'),('M24','group.manage'),('M24','group.verify'),('M24','pilgrim.verify'),
 ('M25','brand.manage'),('M25','brand.verify'),('M28','audit.view')
$$;
create function global_private.provision_executive(target uuid,domain text) returns boolean
language sql stable security definer set search_path='' as $$
 select global_private.executive() and exists(select from public.organizations o join public.entitlements e on e.org_id=o.id
  where o.id=target and o.active and e.module=domain and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now()))
$$;

create or replace function public.global_structure_change(target uuid,unit uuid,operation text,label text,parent uuid,expected integer)
returns void language plpgsql security definer set search_path='' as $$
declare old global_private.organization_units; title text:=nullif(trim(label),''); unit_kind text; event_name text;
begin
  if not coalesce(public.global_structure_access(target),false)
    and not coalesce(operation in ('branch','department') and global_private.provision_executive(target,'M03'),false) then raise insufficient_privilege; end if;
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

create function public.global_provision_available(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(global_private.executive(),false) and exists(select from public.organizations where id=target and active)
$$;

create function public.global_provision_desk(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege;end if;
 if not exists(select from public.organizations where id=target and active) then raise insufficient_privilege;end if;
 return jsonb_build_object(
 'organization',(select display_name from public.organizations where id=target),
 'canBuild',global_private.provision_executive(target,'M03'),
 'canManage',global_private.provision_executive(target,'M04'),
 'modules',coalesce((select jsonb_agg(jsonb_build_object('code',e.module,'until',e.ends_at) order by e.module) from public.entitlements e
  where e.org_id=target and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())),'[]'),
 'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'kind',u.kind,'name',concat_ws(' / ',b.name,u.name)) order by u.kind,u.name)
  from global_private.organization_units u left join global_private.organization_units b on (b.org_id,b.id)=(u.org_id,u.parent_id)
  where u.org_id=target and u.active and (b.id is null or b.active)),'[]'),
 'designations',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'archived',d.archived_at is not null) order by d.title) from global_private.staff_designations d where d.org_id=target),'[]'),
 'templates',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'base',t.base,'scopes',t.scopes,'archived',t.archived_at is not null) order by t.title)
  from global_private.staff_role_templates t where t.org_id=target),'[]'),
 'options',coalesce((select jsonb_agg(jsonb_build_object('module',p.module,'capability',p.capability) order by p.module,p.capability)
  from global_private.provision_permissions() p where global_private.provision_executive(target,p.module)),'[]'),
 'proposals',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'email',u.email,'request',
  coalesce(t.title,p.capability),'scopes',coalesce(t.scopes,array[p.capability]),'until',p.expires_at,'deadline',p.deadline,'canReview',p.proposer<>auth.uid()) order by p.created_at)
  from global_private.staff_permission_proposals p join auth.users u on u.id=p.employee
  left join global_private.staff_role_templates t on (t.org_id,t.id)=(p.org_id,p.template)
  where p.org_id=target and p.reviewed_at is null and p.deadline>now()
  and global_private.provision_executive(target,'M04')),'[]'),
 'people',coalesce((select jsonb_agg(jsonb_build_object('id',m.person_id,'email',u.email,'designation',m.designation,'unit',m.unit_id,
  'grants',(select coalesce(jsonb_agg(jsonb_build_object('capability',g.permission,'until',g.expires_at,'managed',p.id) order by g.permission),'[]')
    from public.permission_grants g left join global_private.staff_provisioned_grants p
      on (p.org_id,p.employee,p.permission,p.expires_at)=(g.org_id,g.person_id,g.permission,g.expires_at) and p.revoked_at is null
    where g.org_id=target and g.person_id=m.person_id))
  order by u.email) from public.memberships m join auth.users u on u.id=m.person_id
  where m.org_id=target and m.active and global_private.provision_executive(target,'M04')
  and not exists(select from public.executive_assignments x where x.person_id=m.person_id)),'[]'));
end $$;

create function public.global_provision_define(target uuid, label text, base_role text, scopes text[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare saved uuid; selected text[];
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) then raise insufficient_privilege;end if;
 if base_role is null then
  insert into global_private.staff_designations(org_id,title) values(target,trim(label))
   on conflict (org_id,(lower(title))) where archived_at is null do nothing returning id into saved;
  if not found then
   return (select d.id from global_private.staff_designations d where d.org_id=target and lower(d.title)=lower(trim(label)) and d.archived_at is null);
  end if;
 else
  select array_agg(distinct p order by p) into selected from unnest(scopes) s(p);
  if selected is null or cardinality(selected)>64 or array_position(selected,null) is not null or exists(
   select from unnest(selected) s(p) where not exists(select from global_private.provision_permissions() a where a.capability=s.p)
  ) then raise check_violation;end if;
  insert into global_private.staff_role_templates(org_id,title,base,scopes)
   values(target,trim(label),base_role,selected) returning id into saved;
 end if;
 insert into public.activity_log(actor,org_id,event,resource)
 values(auth.uid(),target,case when base_role is null then 'staff.designation_defined' else 'staff.template_defined' end,saved);
 return saved;
end $$;

create function public.global_provision_invite(target uuid,address text,designation_key uuid,destination uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare title text; saved uuid;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) then raise insufficient_privilege;end if;
 select d.title into title from global_private.staff_designations d where d.org_id=target and d.id=designation_key and d.archived_at is null;
 if not found or (destination is not null and not exists(select from global_private.organization_units where org_id=target and id=destination and active))
  or exists(select from auth.users u where lower(u.email)=lower(trim(address)) and (
    exists(select from public.memberships where org_id=target and person_id=u.id)
    or exists(select from public.executive_assignments where person_id=u.id))) then raise insufficient_privilege;end if;
 saved:=public.global_staff_invite(target,address,title,'membership.only');
 update public.staff_invitations i set designation_id=designation_key,unit_id=destination where i.id=saved and (
  i.designation_id is null or (i.designation_id,i.unit_id) is not distinct from (designation_key,destination));
 if not found then raise serialization_failure;end if;
 return saved;
end $$;

create function global_private.sync_provisioned_designation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.designation is distinct from old.designation then
  new.designation_id := (select d.id from global_private.staff_designations d
   where d.org_id=new.org_id and d.title=new.designation and d.archived_at is null);
 end if;
 return new;
end $$;
create trigger sync_provisioned_designation before update of designation on public.memberships
 for each row execute function global_private.sync_provisioned_designation();
revoke all on function global_private.sync_provisioned_designation() from public,anon,authenticated;

create function global_private.finish_provisioned_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.designation_id is null then return new;end if;
 perform 1 from global_private.staff_designations where org_id=new.org_id and id=new.designation_id and archived_at is null for share;
 if not found then raise insufficient_privilege;end if;
 if not exists(select from public.entitlements e where e.org_id=new.org_id and e.module='M04'
  and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())) or
  exists(select from public.executive_assignments e where e.person_id=new.recipient) then raise insufficient_privilege;end if;
 if new.unit_id is not null then
  perform 1 from global_private.organization_units u where u.org_id=new.org_id and u.id=new.unit_id and u.active for share;
  if not found then raise insufficient_privilege;end if;
 end if;
 update public.memberships set designation_id=new.designation_id,unit_id=new.unit_id,
  placement_revision=placement_revision+case when new.unit_id is null then 0 else 1 end
  where (org_id,person_id)=(new.org_id,new.recipient);
 return new;
end $$;
create trigger finish_provisioned_invitation after update of status on public.staff_invitations
 for each row when (new.status='accepted' and old.status='pending') execute function global_private.finish_provisioned_invitation();

create function global_private.apply_provisioned_grant(target uuid,person uuid,attempt uuid,template_id uuid,capability text,until_at timestamptz,authority text)
returns void language plpgsql security definer set search_path='' as $$
declare selected text[]; p record; previous global_private.staff_provisioned_grants;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or person=auth.uid()
  or exists(select from public.executive_assignments x where x.person_id=person) then raise insufficient_privilege;end if;
 perform 1 from public.memberships m where m.org_id=target and m.person_id=person and m.active for update;
 if not found then raise insufficient_privilege;end if;
 if (template_id is null)=(capability is null) then raise check_violation;end if;
 if template_id is null then selected:=array[capability]; else
  select t.scopes into selected from global_private.staff_role_templates t where t.org_id=target and t.id=template_id
   and t.archived_at is null for share;
 end if;
 if selected is null or until_at is null or not isfinite(until_at) or until_at<=now() or authority is null
  or exists(select from public.entitlements e where e.org_id=target and e.module='M04' and e.ends_at<until_at)
 then raise insufficient_privilege;end if;
 if exists(select from global_private.staff_provisioned_grants where org_id=target and batch=attempt) then
  if (select array_agg(g.permission order by g.permission) from global_private.staff_provisioned_grants g
   where g.org_id=target and g.batch=attempt and (g.employee,g.issuer,g.template,g.expires_at,g.proof)
   is not distinct from (person,auth.uid(),template_id,until_at,trim(authority)) and g.revoked_at is null) = selected then return;end if;
  raise unique_violation;
 end if;
 for p in select s.cap, a.module from unnest(selected) s(cap) left join global_private.provision_permissions() a on a.capability=s.cap loop
  if not exists(select from public.entitlements e where e.module=p.module and e.org_id=target and e.starts_at<=now() and (e.ends_at is null or e.ends_at>=until_at))
  then raise insufficient_privilege;end if;
  select * into previous from global_private.staff_provisioned_grants g where g.org_id=target and g.employee=person and g.permission=p.cap and g.revoked_at is null;
  if found then
   if previous.expires_at>now() then raise unique_violation;end if;
   delete from public.permission_grants g where (g.org_id,g.person_id,g.permission,g.expires_at)=(target,person,p.cap,previous.expires_at);
   update global_private.staff_provisioned_grants set revoked_at=clock_timestamp(),revoked_by=auth.uid(),revoke_ref='Expired' where id=previous.id;
  end if;
  insert into public.permission_grants(org_id,person_id,permission,expires_at) values(target,person,p.cap,until_at);
  insert into global_private.staff_provisioned_grants(org_id,employee,module,permission,template,batch,issuer,expires_at,proof)
  values(target,person,p.module,p.cap,template_id,attempt,auth.uid(),until_at,trim(authority));
 end loop;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.permissions_issued',attempt);
end $$;

create function public.global_provision_revoke(target uuid,item uuid,proof text) returns void
language plpgsql security definer set search_path='' as $$
declare g global_private.staff_provisioned_grants;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or proof is null or length(trim(proof)) not between 4 and 180
 then raise insufficient_privilege;end if;
 select * into g from global_private.staff_provisioned_grants where org_id=target and id=item;
 if not found or g.employee=auth.uid() or exists(select from public.executive_assignments x where x.person_id=g.employee)
 then raise insufficient_privilege;end if;
 perform 1 from public.memberships where org_id=target and person_id=g.employee for update;
 select * into strict g from global_private.staff_provisioned_grants where id=item for update;
 if g.revoked_at is not null then return;end if;
 delete from public.permission_grants p where (p.org_id,p.person_id,p.permission,p.expires_at)=(target,g.employee,g.permission,g.expires_at);
 update global_private.staff_provisioned_grants set revoked_at=clock_timestamp(),revoked_by=auth.uid(),revoke_ref=trim(global_provision_revoke.proof) where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.permission_revoked',item);
end $$;

create function public.global_provision_grant(target uuid,person uuid,attempt uuid,template_id uuid,capability text,until_at timestamptz,authority text)
returns void language plpgsql security definer set search_path='' as $$
declare p global_private.staff_permission_proposals;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or person=auth.uid()
  or exists(select from public.executive_assignments x where x.person_id=person)
  or not exists(select from public.memberships m where m.org_id=target and m.person_id=person and m.active)
  or until_at is null or not isfinite(until_at) or until_at<=now()
  or capability is not null and not exists(select from global_private.provision_permissions() o where o.capability=global_provision_grant.capability
    and global_private.provision_executive(target,o.module))
  or template_id is not null and not exists(select from global_private.staff_role_templates t where (t.org_id,t.id)=(target,template_id) and t.archived_at is null)
 then raise insufficient_privilege;end if;
 insert into global_private.staff_permission_proposals(id,org_id,employee,template,capability,expires_at,proof,proposer)
 values(attempt,target,person,template_id,capability,until_at,trim(authority),auth.uid()) on conflict(id) do nothing;
 if not found then
  select * into strict p from global_private.staff_permission_proposals where id=attempt;
  if (p.org_id,p.employee,p.template,p.capability,p.expires_at,p.proof,p.proposer)
   is not distinct from (target,person,template_id,capability,until_at,trim(authority),auth.uid()) then return;end if;
  raise unique_violation;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.permissions_proposed',attempt);
end $$;

create function public.global_provision_review(target uuid,item uuid,choice text) returns void
language plpgsql security definer set search_path='' as $$
declare p global_private.staff_permission_proposals;
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or choice is null or choice not in ('approved','declined')
 then raise insufficient_privilege;end if;
 select * into p from global_private.staff_permission_proposals where org_id=target and id=item for update;
 if not found or p.proposer=auth.uid() then raise insufficient_privilege;end if;
 if p.reviewer=auth.uid() and p.decision=choice then return;end if;
 if p.reviewer is not null or p.deadline<=now() or not exists(
   select from public.executive_assignments x join auth.users u on u.id=x.person_id
   where x.person_id=p.proposer and x.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
 then raise insufficient_privilege;end if;
 if choice='approved' then
  perform global_private.apply_provisioned_grant(target,p.employee,item,p.template,p.capability,p.expires_at,p.proof);
 end if;
 update global_private.staff_permission_proposals set reviewer=auth.uid(),reviewed_at=clock_timestamp(),decision=choice where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.permissions_'||choice,item);
end $$;

create function public.global_provision_archive(target uuid,item uuid,kind text,proof text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(global_private.provision_executive(target,'M04'),false) or proof is null
  or length(trim(proof)) not between 4 and 180 then raise insufficient_privilege;end if;
 if kind='template' then
  update global_private.staff_role_templates set archived_at=clock_timestamp() where id=item and org_id=target and archived_at is null;
 elsif kind='designation' then
  update global_private.staff_designations set archived_at=clock_timestamp() where id=item and org_id=target and archived_at is null;
 else raise invalid_parameter_value;end if;
 if not found then raise insufficient_privilege;end if;
 insert into global_private.staff_definition_archives(org_id,definition,kind,actor,proof) values(target,item,kind,auth.uid(),trim(proof));
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'staff.'||kind||'_archived',item);
end $$;

create table global_private.staff_definition_archives (
 org_id uuid not null references public.organizations, definition uuid not null, kind text not null check(kind in('template','designation')),
 actor uuid not null references auth.users, proof text not null, archived_at timestamptz not null default clock_timestamp(), primary key(org_id,definition,kind)
);
alter table global_private.staff_definition_archives enable row level security;
revoke all on global_private.staff_definition_archives from public,anon,authenticated;
revoke all on function public.global_provision_archive(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_provision_archive(uuid,uuid,text,text) to authenticated;

create function public.global_my_provisioned_access(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('designation',m.designation,'roles',coalesce((
  select jsonb_agg(jsonb_build_object('id',v.batch,'name',v.title,'until',v.expires_at,'scope',v.scope) order by v.title,v.batch)
  from (select g.batch,t.title,g.expires_at,array_agg(g.permission order by g.permission) as scope
   from global_private.staff_provisioned_grants g join global_private.staff_role_templates t on (t.org_id,t.id)=(g.org_id,g.template)
   join public.permission_grants p on (p.org_id,p.person_id,p.permission,p.expires_at)=(g.org_id,g.employee,g.permission,g.expires_at)
   where g.org_id=target and g.employee=auth.uid() and g.revoked_at is null and global_private.allowed(target,g.module,g.permission)
   group by g.batch,t.title,g.expires_at) v),'[]'))
 from public.memberships m join public.organizations o on o.id=m.org_id and o.active
 where m.org_id=target and m.person_id=auth.uid() and m.active and global_private.verified()
$$;
revoke all on function public.global_my_provisioned_access(uuid) from public,anon,authenticated;
grant execute on function public.global_my_provisioned_access(uuid) to authenticated;

revoke all on function global_private.apply_provisioned_grant(uuid,uuid,uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.global_provision_available(uuid),public.global_provision_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_provision_available(uuid),public.global_provision_review(uuid,uuid,text) to authenticated;
revoke all on function global_private.provision_permissions(),global_private.provision_executive(uuid,text),global_private.finish_provisioned_invitation() from public,anon,authenticated;
revoke all on function public.global_provision_desk(uuid),public.global_provision_define(uuid,text,text,text[]),
 public.global_provision_invite(uuid,text,uuid,uuid),public.global_provision_grant(uuid,uuid,uuid,uuid,text,timestamptz,text),
 public.global_provision_revoke(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_provision_desk(uuid),public.global_provision_define(uuid,text,text,text[]),
 public.global_provision_invite(uuid,text,uuid,uuid),public.global_provision_grant(uuid,uuid,uuid,uuid,text,timestamptz,text),
 public.global_provision_revoke(uuid,uuid,text) to authenticated;
commit;
