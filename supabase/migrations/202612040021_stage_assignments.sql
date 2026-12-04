begin;

create function global_private.stage_officers(target uuid, module_code text)
returns table(person uuid, name text) language sql stable security definer set search_path='' as $$
  select m.person_id,p.display_name from public.memberships m join public.organizations o on o.id=m.org_id and o.active
    join public.permission_grants g using(org_id,person_id)
    join public.entitlements t on t.org_id=m.org_id and t.module=module_code
    join auth.users u on u.id=m.person_id
    left join global_private.account_profiles p on p.person_id=m.person_id
    where m.org_id=target and m.active and g.permission='stage.record' and (g.expires_at is null or g.expires_at>now())
    and t.starts_at<=now() and (t.ends_at is null or t.ends_at>now())
    and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
$$;

create function public.global_stage_assignments(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('item',s.case_id,'step',s.position,'officer',s.responsible,'due',s.due_at,
    'choices',(select coalesce(jsonb_agg(jsonb_build_object('id',p.person,'name',p.name) order by p.name,p.person),'[]'::jsonb)
      from global_private.stage_officers(target,s.domain) p where p.person<>a.applicant_id))
    order by s.due_at,s.case_id,s.position),'[]'::jsonb)
  from public.case_stages s join public.employment_cases c on c.id=s.case_id and c.status='active'
    join public.applications a on a.id=c.application_id
    where s.owner_org=target and global_private.allowed(target,'M19','case.manage') and s.recorded_at is null
$$;

create function public.global_assign_stage(target uuid,item uuid,step integer,officer uuid,deadline timestamptz,prior_officer uuid,prior_deadline timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare stage public.case_stages; applicant uuid;
begin
  if not global_private.allowed(target,'M19','case.manage') then raise insufficient_privilege; end if;
  select a.applicant_id into applicant from public.employment_cases c join public.applications a on a.id=c.application_id
    where c.id=item and c.owner_org=target and c.status='active' for update of c;
  if not found then raise insufficient_privilege; end if;
  select * into stage from public.case_stages where case_id=item and position=step for update;
  if not found or stage.recorded_at is not null or applicant=officer or not exists(
    select 1 from global_private.stage_officers(target,stage.domain) p where p.person=officer
  ) then raise insufficient_privilege; end if;
  if stage.responsible=officer and stage.due_at=deadline then return; end if;
  if deadline is null or not isfinite(deadline) or deadline<=now() then raise exception 'Future deadline required' using errcode='22023'; end if;
  if stage.responsible is distinct from prior_officer or stage.due_at is distinct from prior_deadline
    then raise exception 'Stage assignment changed' using errcode='40001'; end if;
  update public.case_stages set responsible=officer,due_at=deadline where case_id=item and position=step;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'stage.'||stage.code||'.assigned',item);
end $$;
revoke all on function global_private.stage_officers(uuid,text),public.global_stage_assignments(uuid),
  public.global_assign_stage(uuid,uuid,integer,uuid,timestamptz,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.global_stage_assignments(uuid),
  public.global_assign_stage(uuid,uuid,integer,uuid,timestamptz,uuid,timestamptz) to authenticated;
commit;
