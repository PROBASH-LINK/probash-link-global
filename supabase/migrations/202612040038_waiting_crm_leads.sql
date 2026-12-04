begin;
create function global_private.next_crm_worker(target uuid) returns uuid language sql stable set search_path='' as $$
 select m.person_id from public.memberships m join public.crm_staff_availability a using(org_id,person_id)
 join public.permission_grants p using(org_id,person_id) join auth.users u on u.id=m.person_id
 where m.org_id=target and m.active and a.accepting and p.permission='crm.assigned' and (p.expires_at is null or p.expires_at>now())
 and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 order by (select count(*) from public.crm_leads l where l.org_id=target and l.assignee=m.person_id and l.status<>'closed'),m.person_id limit 1
$$;
revoke all on function global_private.next_crm_worker(uuid) from public,anon,authenticated;
create or replace function public.global_crm_intake(target uuid, source_reference text, title text) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; agent uuid;
begin
 if not global_private.allowed(target,'M09','crm.intake') then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text, 9));
 select id into saved from public.crm_leads where org_id=target and inquiry_ref=trim(source_reference);
 if saved is not null then return saved; end if;
 agent:=global_private.next_crm_worker(target);
 insert into public.crm_leads(org_id,inquiry_ref,subject,assignee,created_by) values(target,trim(source_reference),trim(title),agent,auth.uid()) returning id into saved;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'crm.received',saved);
 return saved;
end $$;

create function public.global_assign_waiting_lead(target uuid,item uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare lead public.crm_leads; worker uuid;
begin
  if not global_private.allowed(target,'M09','crm.intake') then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text,9));
  select * into lead from public.crm_leads where org_id=target and id=item for update;
  if not found then raise insufficient_privilege; end if;
  if lead.assignee is not null then return true; end if;
  if lead.status<>'new' then raise exception 'Lead is no longer waiting' using errcode='40001'; end if;
  worker:=global_private.next_crm_worker(target);
  if worker is null then return false; end if;
  update public.crm_leads set assignee=worker where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'crm.waiting_assigned',item);
  return true;
end $$;
revoke all on function public.global_assign_waiting_lead(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_assign_waiting_lead(uuid,uuid) to authenticated;
commit;
