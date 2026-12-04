begin;
-- No provider or price is enabled by this migration. Rates are USD per million standard text tokens.
create table global_private.model_spending_limits (
  model text primary key check(model ~ '^openai:[a-zA-Z0-9][a-zA-Z0-9._-]{0,90}$'),
  input_rate numeric(14,6) not null check(input_rate>0 and input_rate<1000000),
  output_rate numeric(14,6) not null check(output_rate>0 and output_rate<1000000),
  daily_usd numeric(14,6) not null check(daily_usd>0 and daily_usd<1000000),
  total_usd numeric(14,6) not null check(total_usd>=daily_usd and total_usd<1000000),
  valid_until timestamptz not null check(isfinite(valid_until))
);
create table global_private.model_cost_reservations (
  job uuid primary key references global_private.assistant_model_jobs,
  model text not null references global_private.model_spending_limits,
  reserved_usd numeric(18,9) not null check(reserved_usd>0), booked_at timestamptz not null default now()
);
create index model_spend_by_day on global_private.model_cost_reservations(model,booked_at);
alter table global_private.model_spending_limits enable row level security;
alter table global_private.model_cost_reservations enable row level security;
revoke all on global_private.model_spending_limits,global_private.model_cost_reservations from public,anon,authenticated;
create function public.global_cloud_model_enabled(target uuid,policy_model text) returns boolean language sql stable security definer set search_path='' as $$
  select public.global_assistant_access(target) and exists(select 1 from global_private.assistant_model_policies p
    join global_private.model_spending_limits b on b.model=p.model where p.org_id=target and p.enabled and p.model=policy_model and b.valid_until>now())
$$;
create function public.global_cloud_model_reserve(target uuid,request_id uuid,policy_model text) returns jsonb language plpgsql security definer set search_path='' as $$
declare budget global_private.model_spending_limits; settings jsonb; charge numeric; spent numeric; today numeric;
begin
  if not public.global_cloud_model_enabled(target,policy_model) then raise insufficient_privilege; end if;
  select * into budget from global_private.model_spending_limits where model=policy_model and valid_until>now() for update;
  if not found then raise insufficient_privilege; end if;
  -- The text-only adapter bounds the complete input body in bytes and caps all generated tokens.
  charge:=ceil((4096*budget.input_rate+128*budget.output_rate)*1000)/1000000000;
  select coalesce(sum(reserved_usd),0),coalesce(sum(reserved_usd) filter(where booked_at>=date_trunc('day',now(),'UTC')),0)
    into spent,today from global_private.model_cost_reservations where model=policy_model;
  if charge+spent>budget.total_usd or charge+today>budget.daily_usd then raise exception 'Approved model budget exhausted' using errcode='54000'; end if;
  settings:=public.global_model_reserve(target,request_id);
  if settings->>'model' is distinct from policy_model then raise insufficient_privilege; end if;
  insert into global_private.model_cost_reservations values(request_id,policy_model,charge,now());
  return settings||jsonb_build_object('cloudReserved',true);
end $$;
revoke all on function public.global_cloud_model_enabled(uuid,text),public.global_cloud_model_reserve(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_cloud_model_enabled(uuid,text),public.global_cloud_model_reserve(uuid,uuid,text) to authenticated;
commit;
