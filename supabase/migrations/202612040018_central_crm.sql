begin;

create table global_private.central_crm_routes (
  channel text not null check (channel in ('phone','web','whatsapp','facebook')),
  source_reference text not null check (length(source_reference) between 4 and 100),
  lead_id uuid unique not null references public.crm_leads(id),
  routed_by uuid not null references auth.users(id),
  consent_recorded_at timestamptz not null default now(),
  primary key(channel,source_reference)
);
alter table global_private.central_crm_routes enable row level security;
revoke all on global_private.central_crm_routes from public,anon,authenticated;

create function global_private.can_route_crm(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select global_private.allowed(target,'M08','crm.route') and global_private.allowed(target,'M09','crm.intake')
$$;
revoke all on function global_private.can_route_crm(uuid) from public,anon,authenticated;

create function public.global_central_crm(channel_name text, source_ref text, subject_text text, consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare destination uuid; saved uuid; existing_title text;
begin
  if not global_private.verified() or consent is distinct from true then raise insufficient_privilege; end if;
  if channel_name is null or channel_name not in ('phone','web','whatsapp','facebook')
    or source_ref is null or length(trim(source_ref)) not between 4 and 100
    or subject_text is null or length(trim(subject_text)) not between 4 and 140
    then raise exception 'Invalid intake' using errcode='22023'; end if;
  if not exists (select 1 from public.memberships where person_id=auth.uid() and global_private.can_route_crm(org_id))
    then raise insufficient_privilege; end if;
  -- Serialize allocation across eligible organizations; the second level uses the tenant intake allocator.
  perform pg_advisory_xact_lock(3109,1);
  select l.id,l.org_id,l.subject into saved,destination,existing_title from global_private.central_crm_routes r
    join public.crm_leads l on l.id=r.lead_id where r.channel=channel_name and r.source_reference=trim(source_ref);
  if found then
    if not global_private.can_route_crm(destination) then raise insufficient_privilege; end if;
    if existing_title<>trim(subject_text) then raise exception 'Source already used' using errcode='23505'; end if;
    return saved;
  end if;
  select m.org_id into destination from public.memberships m
    join public.crm_staff_availability a using(org_id,person_id)
    join public.permission_grants p using(org_id,person_id)
    join auth.users u on u.id=m.person_id
    where m.active and a.accepting and p.permission='crm.assigned' and (p.expires_at is null or p.expires_at>now())
      and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      and global_private.can_route_crm(m.org_id)
    group by m.org_id
    order by (select count(*) from public.crm_leads l where l.org_id=m.org_id and l.status<>'closed')::numeric/count(*),m.org_id
    limit 1;
  if destination is null then raise exception 'No eligible team' using errcode='P0002'; end if;
  saved:=public.global_crm_intake(destination,'central-'||gen_random_uuid()::text,trim(subject_text));
  if not exists(select 1 from public.crm_leads where id=saved and assignee is not null)
    then raise exception 'Availability changed' using errcode='40001'; end if;
  insert into global_private.central_crm_routes(channel,source_reference,lead_id,routed_by)
    values(channel_name,trim(source_ref),saved,auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),destination,'crm.central_routed',saved);
  return saved;
end $$;

create function public.global_central_crm_access() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.memberships where person_id=auth.uid() and global_private.can_route_crm(org_id))
$$;
revoke all on function public.global_central_crm(text,text,text,boolean), public.global_central_crm_access() from public,anon,authenticated;
grant execute on function public.global_central_crm(text,text,text,boolean), public.global_central_crm_access() to authenticated;
commit;
