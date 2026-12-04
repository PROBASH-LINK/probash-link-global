begin;
create table global_private.dispute_assignments (
  dispute_id uuid primary key references public.case_disputes, assigner uuid not null references auth.users,
  reviewer uuid not null references auth.users, assignment_ref text not null, assigned_at timestamptz not null default now(),
  check(assigner<>reviewer)
);
alter table global_private.dispute_assignments enable row level security;
revoke all on global_private.dispute_assignments from public,anon,authenticated;

create function public.global_dispute_triage(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'mine',a.reviewer=auth.uid(),
   'choices',case when a.dispute_id is null or a.assigner=auth.uid() then (
     select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',coalesce(pr.display_name,m.person_id::text)) order by m.person_id),'[]'::jsonb)
     from public.memberships m join auth.users u on u.id=m.person_id
       join public.permission_grants g on (g.org_id,g.person_id)=(m.org_id,m.person_id)
       left join global_private.account_profiles pr on pr.person_id=m.person_id
     where m.org_id=target and m.active and m.person_id<>d.raised_by and m.person_id<>auth.uid() and u.email_confirmed_at is not null
       and (u.banned_until is null or u.banned_until<=now()) and g.permission='dispute.resolve' and (g.expires_at is null or g.expires_at>now())
   ) else '[]'::jsonb end,'reviewer',a.reviewer) order by d.created_at),'[]'::jsonb)
 from public.case_disputes d join public.employment_cases c on c.id=d.case_id
 left join global_private.dispute_assignments a on a.dispute_id=d.id
 where global_private.allowed(target,'M22','dispute.resolve') and c.owner_org=target and d.raised_by<>auth.uid() and d.subject_person is null and d.resolved_by is null
$$;
create function public.global_assign_dispute(target uuid,item uuid,person uuid,previous uuid,proof text) returns void language plpgsql security definer set search_path='' as $$
declare d public.case_disputes; a global_private.dispute_assignments;
begin
  if not global_private.allowed(target,'M22','dispute.resolve') then raise insufficient_privilege; end if;
  select d0.* into d from public.case_disputes d0 join public.employment_cases c on c.id=d0.case_id
    where d0.id=item and c.owner_org=target and d0.resolved_by is null and d0.subject_person is null and d0.raised_by<>auth.uid() for update of c,d0;
  if not found then raise insufficient_privilege; end if;
  select * into a from global_private.dispute_assignments where dispute_id=item;
  if a.reviewer is distinct from previous then raise exception 'Assignment changed' using errcode='40001'; end if;
  if a.dispute_id is not null and a.assigner<>auth.uid() then raise insufficient_privilege; end if;
  if person=auth.uid() or person=d.raised_by or not exists(select 1 from public.memberships m join public.permission_grants g using(org_id,person_id)
    join auth.users u on u.id=m.person_id where m.org_id=target and m.active and m.person_id=person and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until<=now()) and g.permission='dispute.resolve' and (g.expires_at is null or g.expires_at>now()))
    then raise insufficient_privilege; end if;
  if proof is null or length(trim(proof)) not between 4 and 180 then raise exception 'Assignment evidence required' using errcode='22023'; end if;
  insert into global_private.dispute_assignments(dispute_id,assigner,reviewer,assignment_ref) values(item,auth.uid(),person,trim(proof))
    on conflict(dispute_id) do update set reviewer=excluded.reviewer,assignment_ref=excluded.assignment_ref,assigned_at=now();
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'dispute.reviewer_assigned',item);
end $$;
create function public.global_resolve_assigned_dispute(target uuid,item uuid,outcome text,proof text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not global_private.allowed(target,'M22','dispute.resolve') then raise insufficient_privilege; end if;
  perform 1 from public.case_disputes d join public.employment_cases c on c.id=d.case_id join global_private.dispute_assignments a on a.dispute_id=d.id
    where c.owner_org=target and d.id=item and d.resolved_by is null and d.subject_person is null and d.raised_by<>auth.uid()
    and a.reviewer=auth.uid() and a.assigner<>auth.uid() for update of c,d;
  if not found then raise insufficient_privilege; end if;
  if outcome is null or outcome not in ('resolved_with_compensation','resolved_without_compensation') or proof is null or length(trim(proof)) not between 4 and 180 then raise exception 'Decision and evidence required' using errcode='22023'; end if;
  update public.case_disputes set disposition=outcome,resolution_ref=trim(proof),resolved_by=auth.uid() where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'dispute.'||outcome,item);
end $$;
revoke all on function public.global_dispute_triage(uuid),public.global_assign_dispute(uuid,uuid,uuid,uuid,text),public.global_resolve_assigned_dispute(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.global_dispute_triage(uuid),public.global_assign_dispute(uuid,uuid,uuid,uuid,text),public.global_resolve_assigned_dispute(uuid,uuid,text,text) to authenticated;
commit;
