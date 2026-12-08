begin;

create function public.global_my_work_alerts(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  leads_allowed boolean := coalesce(global_private.allowed(target,'M09','crm.assigned'), false);
  work_allowed boolean := coalesce(global_private.allowed(target,'M21','work.submit'), false);
begin
  if not (leads_allowed or work_allowed) then
    raise insufficient_privilege;
  end if;
  return jsonb_build_object(
    'newLeads', case when leads_allowed then (
      select count(*) from public.crm_leads l
      where l.org_id=target and l.assignee=auth.uid() and l.status='new'
    ) end,
    'openWork', case when work_allowed then (
      select count(*) from global_private.employee_work w
      where w.org_id=target and w.employee=auth.uid()
        and w.starts <= (now() at time zone 'UTC')::date
        and not exists (
          select from global_private.employee_work_results r
          where r.work_id=w.id and r.decision is distinct from 'returned'
        )
    ) end
  );
end $$;

revoke all on function public.global_my_work_alerts(uuid) from public,anon,authenticated;
grant execute on function public.global_my_work_alerts(uuid) to authenticated;

commit;
