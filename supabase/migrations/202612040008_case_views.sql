begin;
create function public.global_case_access(target uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select global_private.allowed(target,'M19','case.manage') or global_private.allowed(target,'M19','case.close') or global_private.allowed(target,'M22','dispute.resolve')
 or exists(select 1 from unnest(array['M13','M14','M15','M16','M17','M18','M19','M20']) d where global_private.allowed(target,d,'stage.record') or global_private.allowed(target,d,'stage.verify')) $$;
create function public.global_case_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manage boolean:=global_private.allowed(target,'M19','case.manage'); closer boolean:=global_private.allowed(target,'M19','case.close'); mediator boolean:=global_private.allowed(target,'M22','dispute.resolve');
begin
 if not public.global_case_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('manage',manage,
 'applications',coalesce((select jsonb_agg(a.id) from public.applications a join public.opportunities o on a.opportunity_id=o.id where manage and a.org_id=target and o.kind='jobs' and a.status='shortlisted' and not exists(select 1 from public.employment_cases c where c.application_id=a.id)),'[]'::jsonb),
 'workflows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',country||' · '||version)) from public.country_workflows where approved and manage),'[]'::jsonb),
 'officers',coalesce((select jsonb_agg(person_id) from public.memberships where active and org_id=target and manage),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'status',c.status,'application',c.application_id,'close',closer and c.status='active',
 'stages',coalesce((select jsonb_agg(jsonb_build_object('position',s.position,'label',s.label,'due',s.due_at,'evidence',s.evidence,'verified',s.verified_at is not null,
 'canRecord',s.responsible=auth.uid() and global_private.allowed(target,s.domain,'stage.record') and s.evidence is null,
 'canVerify',s.responsible<>auth.uid() and global_private.allowed(target,s.domain,'stage.verify') and s.evidence is not null and s.verified_at is null) order by s.position) from public.case_stages s where s.case_id=c.id and (manage or closer or (s.responsible=auth.uid() and global_private.allowed(target,s.domain,'stage.record')) or global_private.allowed(target,s.domain,'stage.verify'))),'[]'::jsonb),
 'disputes',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'detail',d.description,'canResolve',d.resolved_by is null and d.subject_person is not null)) from public.case_disputes d where d.case_id=c.id and mediator and d.subject_person is distinct from auth.uid() and d.raised_by<>auth.uid()),'[]'::jsonb)))
 from public.employment_cases c where c.owner_org=target and (manage or closer or exists(select 1 from public.case_disputes d where d.case_id=c.id and mediator and d.subject_person is distinct from auth.uid() and d.raised_by<>auth.uid()) or exists(select 1 from public.case_stages s where s.case_id=c.id and ((s.responsible=auth.uid() and global_private.allowed(target,s.domain,'stage.record')) or global_private.allowed(target,s.domain,'stage.verify'))))),'[]'::jsonb));
end $$;
create function public.global_my_cases() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',o.title,'status',c.status,
 'stages',(select jsonb_agg(jsonb_build_object('label',s.label,'verified',s.verified_at is not null,'due',s.due_at) order by s.position) from public.case_stages s where s.case_id=c.id),
 'disputes',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'outcome',d.disposition)) from public.case_disputes d where d.case_id=c.id and d.raised_by=auth.uid()),'[]'::jsonb))) ,'[]'::jsonb) from public.employment_cases c join public.applications a on a.id=c.application_id join public.opportunities o on a.opportunity_id=o.id where global_private.verified() and a.applicant_id=auth.uid() $$;
revoke all on function public.global_case_access(uuid),public.global_case_desk(uuid),public.global_my_cases() from public,anon,authenticated;
grant execute on function public.global_case_access(uuid),public.global_case_desk(uuid),public.global_my_cases() to authenticated;
commit;