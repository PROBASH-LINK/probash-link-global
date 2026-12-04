begin;
create function global_private.review_allowed(target public.applications) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.opportunities j where (j.id,j.org_id)=(target.opportunity_id,target.org_id)
 and case j.kind when 'jobs' then global_private.allowed(j.org_id,'M10','recruitment.review') else global_private.allowed(j.org_id,'M21','careers.review') end) $$;
revoke all on function global_private.review_allowed(public.applications) from public,anon,authenticated;
grant execute on function global_private.review_allowed(public.applications) to authenticated;
drop policy own_application on public.applications;
create policy own_application on public.applications for select to authenticated using
 ((global_private.verified() and applicant_id=auth.uid()) or global_private.review_allowed(applications));
create function public.global_workspaces() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('executive',coalesce(global_private.executive(),false),
 'organizations',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.display_name) order by o.display_name)
 from public.organizations o join public.memberships m on o.id=m.org_id where m.person_id=auth.uid() and m.active and o.active and global_private.verified()),'[]'::jsonb)) $$;
create function public.global_review_queue(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not(global_private.allowed(target,'M10','recruitment.review') or global_private.allowed(target,'M21','careers.review')) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'title',o.title,'kind',o.kind,'statement',a.statement,'status',a.status) order by a.created_at),'[]'::jsonb)
 from public.applications a join public.opportunities o on o.id=a.opportunity_id where a.org_id=target and global_private.review_allowed(a));
end $$;
create function public.global_review(target uuid, application uuid, previous text, decision text) returns void language plpgsql security definer set search_path='' as $$
declare item public.applications;
begin
 select * into item from public.applications a where a.id=application and a.org_id=target for update;
 if item.id is null or not global_private.review_allowed(item) or item.applicant_id=auth.uid() then raise insufficient_privilege; end if;
 if item.status<>previous or not ((previous='submitted' and decision in ('under_review','rejected')) or (previous='under_review' and decision in ('shortlisted','rejected'))) then raise exception 'Decision conflict'; end if;
 update public.applications set status=decision where id=item.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'application.'||decision,item.id);
end $$;
create function public.global_executive_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
 return jsonb_build_object('organizations',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',display_name) order by display_name) from public.organizations where active),'[]'::jsonb),
 'changes',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'org',o.display_name,'module',g.module,'until',g.valid_until,'canApprove',g.proposer<>auth.uid(),'expires',g.expires_at) order by g.proposed_at)
 from public.governance_changes g join public.organizations o on g.org_id=o.id where g.executed_at is null and g.expires_at>now()),'[]'::jsonb));
end $$;
revoke all on function public.global_workspaces(),public.global_review_queue(uuid),public.global_review(uuid,uuid,text,text),public.global_executive_queue() from public,anon,authenticated;
grant execute on function public.global_workspaces(),public.global_review_queue(uuid),public.global_review(uuid,uuid,text,text),public.global_executive_queue() to authenticated;
commit;