begin;
create table global_private.account_email_changes (
  person_id uuid primary key references auth.users(id), requested_email text not null,
  valid_until timestamptz not null, started boolean not null default false
);
alter table global_private.account_email_changes enable row level security;
revoke all on global_private.account_email_changes from public,anon,authenticated;

create function public.global_account_step_up() returns boolean language sql stable security definer set search_path='' as $$
 with methods as (
   select item->>'method' method, case when jsonb_typeof(item->'timestamp')='number' then (item->>'timestamp')::numeric end stamp
   from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) item
 ), recent as (
   select method from methods where stamp between extract(epoch from now())-600 and extract(epoch from now())+5
 )
 select global_private.verified() and coalesce(auth.jwt()->>'aal'='aal2',false)
   and exists(select 1 from recent where method in ('password','oauth','otp'))
   and exists(select 1 from recent where method in ('totp','mfa/totp'))
$$;
create function public.global_request_my_email(new_email text) returns void
language plpgsql security definer set search_path='' as $$
declare wanted text:=lower(trim(new_email)); person uuid:=auth.uid();
begin
  if not public.global_account_step_up() then raise insufficient_privilege; end if;
  if wanted is null or length(wanted)>254 or wanted !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Invalid address'; end if;
  if exists(select 1 from auth.users where id=person and lower(email)=wanted) then raise exception 'Address already in use'; end if;
  insert into global_private.account_email_changes(person_id,requested_email,valid_until)
  values(person,wanted,now()+interval '10 minutes')
  on conflict(person_id) do update set requested_email=excluded.requested_email,valid_until=excluded.valid_until,started=false;
  insert into public.activity_log(actor,event,resource) values(person,'account.email_change_requested',person);
end $$;
create function global_private.guard_account_email() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  wanted text:=nullif(lower(trim(to_jsonb(new)->>'email_change')),'');
  prior text:=nullif(lower(trim(to_jsonb(old)->>'email_change')),'');
begin
  if old.email_confirmed_at is null then return new; end if;
  if lower(new.email) is distinct from lower(old.email) then
    delete from global_private.account_email_changes where person_id=old.id and started and valid_until>clock_timestamp()
      and requested_email=lower(new.email) and prior=requested_email;
    if not found then raise insufficient_privilege; end if;
    insert into public.activity_log(actor,event,resource) values(old.id,'account.email_changed',old.id);
  elsif wanted is not null and wanted is distinct from prior then
    update global_private.account_email_changes set started=true,valid_until=clock_timestamp()+interval '24 hours'
      where person_id=old.id and requested_email=wanted and not started and valid_until>clock_timestamp();
    if not found then raise insufficient_privilege; end if;
  end if;
  return new;
end $$;
create trigger global_protect_verified_email before update on auth.users
  for each row execute function global_private.guard_account_email();
revoke all on function global_private.guard_account_email(),public.global_account_step_up(),public.global_request_my_email(text) from public,anon,authenticated;
grant execute on function public.global_account_step_up(),public.global_request_my_email(text) to authenticated;
commit;
