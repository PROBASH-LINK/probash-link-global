begin;
create table global_private.organization_activation_reviews (
  id uuid primary key, registration uuid not null references public.organization_registrations,
  proposer uuid not null references auth.users, agreement_ref text not null check(length(trim(agreement_ref)) between 4 and 180),
  proposed_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null default clock_timestamp()+interval '1 day',
  reviewer uuid references auth.users, decision text check(decision in ('approved','declined')),
  decision_ref text check(length(trim(decision_ref)) between 4 and 180), decided_at timestamptz,
  check(proposer<>reviewer), check((reviewer is null)=(decision is null)),
  check((decision is null)=(decided_at is null)), check((decision is null)=(decision_ref is null))
);
create index organization_activation_history on global_private.organization_activation_reviews(registration,proposed_at desc);
create unique index organization_activation_once on global_private.organization_activation_reviews(registration) where decision='approved';
alter table global_private.organization_activation_reviews enable row level security;
revoke all on global_private.organization_activation_reviews from public,anon,authenticated;

create function public.global_org_activation(registration_id uuid, request_id uuid, operation text, evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.organization_registrations; org public.organizations; item global_private.organization_activation_reviews;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  if request_id is null or evidence is null or length(trim(evidence)) not between 4 and 180 then
    raise exception 'A request and evidence reference are required' using errcode='22023'; end if;
  select * into r from public.organization_registrations where id=registration_id and status='verified' for update;
  if not found or r.applicant=auth.uid() then raise insufficient_privilege; end if;
  select * into org from public.organizations where id=r.org_id and code='registration-'||r.id for update;
  if not found then raise insufficient_privilege; end if;
  select * into item from global_private.organization_activation_reviews where id=request_id;
  if item.id is not null then
    if item.registration<>r.id then raise insufficient_privilege; end if;
    if operation='propose' and item.proposer=auth.uid() and item.agreement_ref=trim(evidence) then return; end if;
    if operation=item.decision and item.reviewer=auth.uid() and item.decision_ref=trim(evidence) then return; end if;
    if item.decision is not null or item.proposer=auth.uid() or item.expires_at<=clock_timestamp() or org.active then raise insufficient_privilege; end if;
  elsif operation<>'propose' or org.active then raise insufficient_privilege; end if;
  if operation='propose' then
    if item.id is not null or exists(select from global_private.organization_activation_reviews
      where registration=r.id and decision is null and expires_at>clock_timestamp()) then
      raise exception 'An activation proposal already exists' using errcode='23505'; end if;
    insert into global_private.organization_activation_reviews(id,registration,proposer,agreement_ref)
      values(request_id,r.id,auth.uid(),trim(evidence));
  elsif operation in ('approved','declined') and item.id is not null then
    if operation='approved' then
      if not exists(select from public.executive_assignments e join auth.users u on u.id=e.person_id
        where e.person_id=item.proposer and e.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
        then raise insufficient_privilege; end if;
      if org.directory_visible or exists(select from public.memberships where org_id=org.id and active)
        or exists(select from public.entitlements where org_id=org.id and (ends_at is null or ends_at>now()))
        or exists(select from public.opportunities where org_id=org.id and published) then
        raise exception 'Existing grants or public listings require a separate lifecycle review' using errcode='23514'; end if;
      update public.organizations set active=true where id=org.id;
    end if;
    update global_private.organization_activation_reviews set reviewer=auth.uid(),decision=operation,
      decision_ref=trim(evidence),decided_at=clock_timestamp() where id=item.id;
  else raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource)
    values(auth.uid(),org.id,'organization.activation_'||operation,request_id);
end $$;

create function public.global_org_activation_desk() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'legal',r.legal_name,'active',o.active,
    'state',case when o.active then 'active' when v.decision is not null then v.decision
      when v.expires_at<=now() then 'expired' when v.id is not null then 'pending' else 'verified' end,
    'proposal',case when global_private.executive() then v.id end,
    'agreement',case when global_private.executive() then v.agreement_ref end,
    'expires',case when global_private.executive() then v.expires_at end,
    'propose',coalesce(global_private.executive(),false) and r.applicant<>auth.uid() and not o.active
      and (v.id is null or v.expires_at<=now() or v.decision='declined'),
    'decide',coalesce(global_private.executive(),false) and r.applicant<>auth.uid() and not o.active
      and v.proposer<>auth.uid() and v.decision is null and v.expires_at>now()) order by r.legal_name,r.id),'[]')
  from public.organization_registrations r join public.organizations o on o.id=r.org_id and o.code='registration-'||r.id
  left join lateral (select * from global_private.organization_activation_reviews where registration=r.id order by proposed_at desc,id desc limit 1) v on true
  where r.status='verified' and global_private.verified() and (r.applicant=auth.uid() or global_private.executive())
$$;
revoke all on function public.global_org_activation(uuid,uuid,text,text),public.global_org_activation_desk() from public,anon,authenticated;
grant execute on function public.global_org_activation(uuid,uuid,text,text),public.global_org_activation_desk() to authenticated;
commit;
