begin;
create function public.global_assistant_brief(target uuid,tool text) returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'UTC')::date; items jsonb;
begin
 if not public.global_assistant_access(target) then raise insufficient_privilege;end if;
 case tool
 when 'own_leads' then
  select coalesce(jsonb_object_agg(s.status,s.total),'{}') into items from (
   select l->>'status' status,count(*) total from jsonb_array_elements(public.global_crm_queue(target)->'leads') l
   where (l->>'mine')::boolean group by l->>'status') s;
 when 'own_deadlines' then
  if not global_private.allowed(target,'M21','work.submit') then raise insufficient_privilege;end if;
  select jsonb_build_object('overdue',count(*) filter(where w.due<today),'today',count(*) filter(where w.due=today),
   'next_seven_days',count(*) filter(where w.due>today and w.due<=today+7)) into items
  from global_private.employee_work w where w.org_id=target and w.employee=auth.uid() and w.starts<=today and not exists(
   select from global_private.employee_work_results r where r.work_id=w.id and r.decision='accepted');
 else raise check_violation;
 end case;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'assistant.read.'||tool,auth.uid());
 return jsonb_build_object('tool',tool,'day',today,'counts',items);
end $$;
revoke all on function public.global_assistant_brief(uuid,text) from public,anon,authenticated;
grant execute on function public.global_assistant_brief(uuid,text) to authenticated;
commit;
