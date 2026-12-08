begin;

-- Existing unqualified grants retain their recorded behavior.
-- New shared actions use an exact module-qualified grant with no fallback to another module.
create or replace function global_private.allowed(target uuid, domain text, capability text) returns boolean language sql stable security definer set search_path=''
as $$ select global_private.verified() and strpos(capability,':')=0 and exists(
 select 1 from public.memberships m join public.organizations o on o.id=m.org_id
 join public.entitlements e on e.org_id=m.org_id and e.module=domain
 join public.permission_grants p on (p.org_id,p.person_id)=(m.org_id,m.person_id)
 where m.org_id=target and m.person_id=auth.uid() and o.active and m.active and p.permission in (capability,domain||':'||capability)
 and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now()) and (p.expires_at is null or p.expires_at>now())) $$;
create or replace function global_private.stage_officers(target uuid, module_code text)
returns table(person uuid, name text) language sql stable security definer set search_path='' as $$
  select distinct m.person_id,p.display_name from public.memberships m join public.organizations o on o.id=m.org_id and o.active
    join public.permission_grants g using(org_id,person_id)
    join public.entitlements t on t.org_id=m.org_id and t.module=module_code
    join auth.users u on u.id=m.person_id
    left join global_private.account_profiles p on p.person_id=m.person_id
    where m.org_id=target and m.active and g.permission in ('stage.record',module_code||':stage.record') and (g.expires_at is null or g.expires_at>now())
    and t.starts_at<=now() and (t.ends_at is null or t.ends_at>now())
    and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
$$;
create or replace function public.global_order_change_decide(target uuid,item uuid,proposal uuid,choice text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; c global_private.digital_order_changes; customer uuid;
begin
  if not global_private.verified() or choice is null or choice not in ('accepted','declined','withdrawn')
    or proof is null or length(trim(proof)) not between 4 and 180 then raise insufficient_privilege; end if;
  select * into o from public.service_orders where id=item for update;
  select requester_id into customer from public.service_requests where id=o.request_id;
  select * into c from global_private.digital_order_changes where order_id=item and id=proposal for update;
  if c.id is null then raise insufficient_privilege; end if;
  if choice='withdrawn' then
    if target is distinct from o.org_id or c.maker<>auth.uid() or not global_private.allowed(target,'M25','order.fulfil') then raise insufficient_privilege; end if;
  elsif target is not null or customer<>auth.uid() or c.maker=auth.uid() then raise insufficient_privilege; end if;
  if c.decision is not null then
    if c.decision=choice and c.decided_by=auth.uid() and c.receipt=trim(proof) then return; end if;
    raise insufficient_privilege;
  end if;
  if o.status<>'accepted' or c.expires<=clock_timestamp() then raise insufficient_privilege; end if;
  if choice='accepted' then
    if not exists(select from public.memberships m join public.organizations g on g.id=m.org_id
      join public.permission_grants p using(org_id,person_id) join public.entitlements e using(org_id)
      join auth.users u on u.id=m.person_id where m.org_id=o.org_id and m.person_id=c.maker and m.active and g.active
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and p.permission in ('order.fulfil','M25:order.fulfil') and (p.expires_at is null or p.expires_at>now()) and e.module='M25'
      and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())) then raise insufficient_privilege; end if;
    if (o.scope_of_work,o.currency,o.amount) is distinct from (c.old_scope,c.currency,c.old_amount) then raise insufficient_privilege; end if;
    if c.milestone is not null then
      update global_private.delivery_milestones set due=c.new_due where id=c.milestone and order_id=item and due=c.old_due and revision=c.milestone_revision and state in ('planned','changes_requested');
      if not found then raise insufficient_privilege; end if;
    end if;
    update public.service_orders set scope_of_work=c.new_scope,amount=c.new_amount where id=item;
  end if;
  update global_private.digital_order_changes set decision=choice,decided_by=auth.uid(),decided_at=clock_timestamp(),receipt=trim(proof) where id=c.id;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'order.change_'||choice,c.id);
end $$;

create or replace function global_private.provision_permissions() returns table(module text,capability text)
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
 ('M25','brand.manage'),('M25','brand.verify'),('M28','audit.view'),
 ('M06','M06:order.fulfil'),
 ('M10','M10:order.fulfil'),
 ('M13','M13:stage.record'),
 ('M13','M13:stage.verify'),
 ('M15','M15:stage.record'),
 ('M15','M15:stage.verify'),
 ('M16','M16:stage.record'),
 ('M16','M16:stage.verify'),
 ('M18','M18:stage.record'),
 ('M18','M18:stage.verify'),
 ('M23','M23:order.fulfil'),
 ('M24','M24:order.fulfil'),
 ('M25','M25:order.fulfil'),
 ('M09','crm.delegate'),
 ('M20','activation.accounts'),
 ('M20','activation.admin'),
 ('M21','discipline.open'),
 ('M21','exit.prepare'),
 ('M21','exit.review'),
 ('M21','grievance.open'),
 ('M21','leave.review'),
 ('M21','measure.assign'),
 ('M21','overtime.review'),
 ('M21','payroll.approve'),
 ('M21','payroll.post'),
 ('M21','payroll.prepare'),
 ('M21','probation.review'),
 ('M21','promotion.prepare'),
 ('M21','staffcase.review'),
 ('M21','task.assign'),
 ('M21','transfer.prepare'),
 ('M24','operator.verify'),
 ('M27','assistant.use')
$$;
create or replace function public.global_my_provisioned_access(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('designation',m.designation,'roles',coalesce((
  select jsonb_agg(jsonb_build_object('id',v.batch,'name',v.title,'until',v.expires_at,'scope',v.scope) order by v.title,v.batch)
  from (select g.batch,t.title,g.expires_at,array_agg(g.permission order by g.permission) as scope
   from global_private.staff_provisioned_grants g join global_private.staff_role_templates t on (t.org_id,t.id)=(g.org_id,g.template)
   join public.permission_grants p on (p.org_id,p.person_id,p.permission,p.expires_at)=(g.org_id,g.employee,g.permission,g.expires_at)
   where g.org_id=target and g.employee=auth.uid() and g.revoked_at is null and global_private.allowed(target,g.module,coalesce(nullif(split_part(g.permission,':',2),''),g.permission))
   group by g.batch,t.title,g.expires_at) v),'[]'))
 from public.memberships m join public.organizations o on o.id=m.org_id and o.active
 where m.org_id=target and m.person_id=auth.uid() and m.active and global_private.verified()
$$;

commit;
