begin;
create table global_private.account_profiles (
  person_id uuid primary key references auth.users(id),
  display_name text not null check (length(display_name) between 1 and 100),
  mobile text check (mobile ~ '^[+][1-9][0-9]{6,14}$'),
  revision integer not null default 1 check (revision > 0)
);
alter table global_private.account_profiles enable row level security;
revoke all on global_private.account_profiles from public, anon, authenticated;

create function public.global_my_account() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  person uuid := auth.uid();
  profile global_private.account_profiles;
  office_key text;
  sessions jsonb := '[]'::jsonb;
  provider_events jsonb := '[]'::jsonb;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select * into profile from global_private.account_profiles where person_id=person;
  select case office when 'MD' then 'platform_founder' when 'DMD' then 'platform_executive' end into office_key
    from public.executive_assignments where person_id=person and active;
  if to_regclass('auth.sessions') is not null then
    select coalesce(jsonb_agg(to_jsonb(s) order by s.started desc),'[]'::jsonb) into sessions
    from (select created_at as started, id::text=auth.jwt()->>'session_id' as current_session
          from auth.sessions where user_id=person and (not_after is null or not_after>now())
          order by created_at desc limit 50) s;
  end if;
  if to_regclass('auth.audit_log_entries') is not null then
    select coalesce(jsonb_agg(to_jsonb(e) order by e.at desc),'[]'::jsonb) into provider_events from
      (select payload->>'action' as event, created_at as at from auth.audit_log_entries
       where payload->>'actor_id'=person::text and payload->>'action' in
         ('login','logout','user_recovery_requested','user_modified','factor_verified','identity_linked','identity_unlinked')
       order by created_at desc limit 25) e;
  end if;
  return jsonb_build_object('name',profile.display_name,'mobile',profile.mobile,'revision',coalesce(profile.revision,0),
    'office',office_key,'sessions',sessions,'securityEvents',provider_events,'events',coalesce((
      select jsonb_agg(to_jsonb(e) order by e.at desc) from
        (select event, recorded_at as at from public.activity_log where actor=person and event like 'account.%'
         order by recorded_at desc, id desc limit 25) e
    ),'[]'::jsonb));
end $$;

create function public.global_save_my_profile(display_name text,mobile_number text,expected integer) returns void
language plpgsql security definer set search_path='' as $$
declare person uuid:=auth.uid();
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(person::text,14));
  if expected is distinct from coalesce((select revision from global_private.account_profiles where person_id=person),0) then
    raise exception 'Profile changed' using errcode='40001';
  end if;
  insert into global_private.account_profiles(person_id,display_name,mobile) values(person,trim(display_name),nullif(trim(mobile_number),''))
  on conflict (person_id) do update set display_name=excluded.display_name,mobile=excluded.mobile,revision=global_private.account_profiles.revision+1;
  insert into public.activity_log(actor,event,resource) values(person,'account.profile_saved',person);
end $$;
revoke all on function public.global_my_account(), public.global_save_my_profile(text,text,integer) from public,anon,authenticated;
grant execute on function public.global_my_account(), public.global_save_my_profile(text,text,integer) to authenticated;

create table global_private.executive_binding_audit (
  person_id uuid primary key references auth.users(id),
  office text not null unique check(office in ('MD','DMD')),
  recorded_by name not null default session_user,
  recorded_at timestamptz not null default now()
);
alter table global_private.executive_binding_audit enable row level security;
revoke all on global_private.executive_binding_audit from public,anon,authenticated;

-- Bootstrap is an operator-only transaction. The application has no EXECUTE grant.
create function global_private.provision_executives(founder_email text,deputy_email text) returns void
language plpgsql security invoker set search_path='' as $$
declare founder uuid; deputy uuid;
begin
  if lower(trim(founder_email))=lower(trim(deputy_email)) then raise exception 'Independent verified accounts required'; end if;
  perform pg_advisory_xact_lock(25004,2);
  select u.id into strict founder from auth.users u where lower(u.email)=lower(trim(founder_email)) and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until<=now()) and exists(select 1 from auth.mfa_factors f where f.user_id=u.id and f.factor_type='totp' and f.status='verified');
  select u.id into strict deputy from auth.users u where lower(u.email)=lower(trim(deputy_email)) and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until<=now()) and exists(select 1 from auth.mfa_factors f where f.user_id=u.id and f.factor_type='totp' and f.status='verified');
  if exists(select 1 from public.executive_assignments) then
    if exists(select 1 from public.executive_assignments where person_id=founder and office='MD' and active)
       and exists(select 1 from public.executive_assignments where person_id=deputy and office='DMD' and active) then return; end if;
    raise exception 'Protected assignment already exists';
  end if;
  insert into public.executive_assignments(person_id,office,active) values(founder,'MD',true),(deputy,'DMD',true);
  insert into global_private.executive_binding_audit(person_id,office) values(founder,'MD'),(deputy,'DMD');
end $$;
revoke all on function global_private.provision_executives(text,text) from public,anon,authenticated;
do $$begin
  if exists(select 1 from pg_roles where rolname='service_role') then
    revoke all on function global_private.provision_executives(text,text) from service_role;
  end if;
end $$;
do $$begin
  if to_regclass('storage.objects') is null then
    if current_user='global_dev_owner' and to_regclass('public.global_local_migrations') is not null then return; end if;
    raise exception 'Supabase Storage is required';
  end if;
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values('global-private-avatars','global-private-avatars',false,2097152,array['image/jpeg','image/png']);
  create policy global_avatar_read on storage.objects for select to authenticated using
    (bucket_id='global-private-avatars' and name=auth.uid()::text||'/profile' and global_private.verified());
  create policy global_avatar_insert on storage.objects for insert to authenticated with check
    (bucket_id='global-private-avatars' and name=auth.uid()::text||'/profile' and global_private.verified());
  create policy global_avatar_update on storage.objects for update to authenticated using
    (bucket_id='global-private-avatars' and name=auth.uid()::text||'/profile' and global_private.verified())
    with check (bucket_id='global-private-avatars' and name=auth.uid()::text||'/profile' and global_private.verified());
end $$;
commit;
