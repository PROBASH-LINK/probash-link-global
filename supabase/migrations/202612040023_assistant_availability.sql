begin;

create function public.global_assistant_access(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M27','assistant.use') and global_private.allowed(target,'M09','crm.assigned')
$$;
create function public.global_assistant_status(target uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_assistant_access(target) then raise insufficient_privilege; end if;
  return coalesce((select accepting from public.crm_staff_availability where org_id=target and person_id=auth.uid()),false);
end $$;
create function public.global_assistant_availability(target uuid,expected boolean,accepting boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare current_value boolean;
begin
  if not public.global_assistant_access(target) or expected is null or accepting is null then raise insufficient_privilege; end if;
  insert into public.crm_staff_availability(org_id,person_id,accepting) values(target,auth.uid(),false) on conflict do nothing;
  select a.accepting into current_value from public.crm_staff_availability a where a.org_id=target and a.person_id=auth.uid() for update;
  if current_value=accepting then return current_value; end if;
  if current_value<>expected then raise exception 'Availability changed' using errcode='40001'; end if;
  perform public.global_crm_availability(target,accepting);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,
    case when accepting then 'assistant.crm_available' else 'assistant.crm_paused' end,auth.uid());
  return public.global_assistant_status(target);
end $$;
revoke all on function public.global_assistant_access(uuid),public.global_assistant_status(uuid),public.global_assistant_availability(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.global_assistant_access(uuid),public.global_assistant_status(uuid),public.global_assistant_availability(uuid,boolean,boolean) to authenticated;
commit;
