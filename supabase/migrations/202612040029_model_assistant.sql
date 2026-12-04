begin;

-- Operator-managed opt-in. No tenant, provider, model or allowance is enabled by default.
create table global_private.assistant_model_policies (
  org_id uuid primary key references public.organizations,
  model text not null check(model ~ '^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,99}$'),
  daily_requests integer not null check(daily_requests between 1 and 200),
  enabled boolean not null default false
);
create table global_private.assistant_model_jobs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations,
  actor uuid not null references auth.users, model text not null, previous boolean not null,
  created_at timestamptz not null default now(), state text not null default 'reserved'
    check(state in ('reserved','suggested','confirmed','failed')),
  suggestion text check(suggestion in ('accept','pause','status','none')),
  unique(org_id,actor,id)
);
create index assistant_model_daily on global_private.assistant_model_jobs(org_id,created_at);
alter table global_private.assistant_model_policies enable row level security;
alter table global_private.assistant_model_jobs enable row level security;
revoke all on global_private.assistant_model_policies,global_private.assistant_model_jobs from public,anon,authenticated;

create function public.global_model_enabled(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select public.global_assistant_access(target) and exists(select 1 from global_private.assistant_model_policies where org_id=target and enabled)
$$;
create function public.global_model_reserve(target uuid,request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare p global_private.assistant_model_policies; current_state boolean; used bigint;
begin
  if not public.global_assistant_access(target) or request_id is null then raise insufficient_privilege; end if;
  select * into p from global_private.assistant_model_policies where org_id=target and enabled for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select 1 from global_private.assistant_model_jobs where id=request_id) then raise exception 'Request already recorded' using errcode='40001'; end if;
  select count(*) into used from global_private.assistant_model_jobs where org_id=target and created_at>=date_trunc('day',now(),'UTC');
  if used>=p.daily_requests then raise exception 'Daily model allowance reached' using errcode='54000'; end if;
  current_state:=public.global_assistant_status(target);
  insert into global_private.assistant_model_jobs(id,org_id,actor,model,previous) values(request_id,target,auth.uid(),p.model,current_state);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'model.reserved',request_id);
  return jsonb_build_object('model',p.model,'previous',current_state);
end $$;

create function public.global_model_proposal(target uuid,item uuid,choice text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.global_model_enabled(target) or choice is null or choice not in ('accept','pause','status','none','failed') then raise insufficient_privilege; end if;
  update global_private.assistant_model_jobs j set state=case when choice='failed' then 'failed' else 'suggested' end,
    suggestion=nullif(choice,'failed') where j.id=item and j.actor=auth.uid() and j.org_id=target and j.state='reserved'
    and now()<j.created_at+interval '10 minutes' and exists(select 1 from global_private.assistant_model_policies p where p.org_id=target and p.model=j.model and p.enabled);
  if not found then raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'model.'||choice,item);
end $$;

create function public.global_model_history(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]'::jsonb) from
    (select j.id,j.created_at,j.state,j.suggestion,j.previous,
      (j.state='suggested' and j.suggestion in ('accept','pause') and j.created_at+interval '10 minutes'>now() and j.model=p.model) confirmable
      from global_private.assistant_model_jobs j join global_private.assistant_model_policies p on p.org_id=j.org_id and p.enabled
      where j.org_id=target and j.actor=auth.uid() and public.global_assistant_access(target) order by j.created_at desc limit 12) t
$$;
create function public.global_model_confirm(target uuid,item uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare j global_private.assistant_model_jobs; actual boolean;
begin
  if not public.global_model_enabled(target) then raise insufficient_privilege; end if;
  select * into j from global_private.assistant_model_jobs where id=item and org_id=target and actor=auth.uid() for update;
  if not found or j.state<>'suggested' or j.suggestion not in ('accept','pause') or now()>=j.created_at+interval '10 minutes'
    or not exists(select 1 from global_private.assistant_model_policies where org_id=target and enabled and model=j.model for share) then raise insufficient_privilege; end if;
  actual:=public.global_assistant_availability(target,j.previous,j.suggestion='accept');
  if actual is distinct from (j.suggestion='accept') then raise exception 'Confirmation failed' using errcode='40001'; end if;
  update global_private.assistant_model_jobs set state='confirmed' where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'model.confirmed',item);
  return actual;
end $$;
revoke all on function public.global_model_enabled(uuid),public.global_model_reserve(uuid,uuid),public.global_model_proposal(uuid,uuid,text),public.global_model_history(uuid),public.global_model_confirm(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_model_enabled(uuid),public.global_model_reserve(uuid,uuid),public.global_model_proposal(uuid,uuid,text),public.global_model_history(uuid),public.global_model_confirm(uuid,uuid) to authenticated;
commit;
