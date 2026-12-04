begin;

create table global_private.hire_invitations (
  invitation_id uuid primary key references public.staff_invitations(id),
  application_id uuid not null references global_private.corporate_employees(application_id)
);
alter table global_private.hire_invitations enable row level security;
revoke all on global_private.hire_invitations from public,anon,authenticated;

create function public.global_hire_invitation_access(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select global_private.allowed(target,'M21','careers.onboard') and global_private.allowed(target,'M04','staff.invite')
$$;

create function public.global_invite_hire(target uuid, application uuid) returns void
language plpgsql security definer set search_path='' as $$
declare hire record; invitation uuid;
begin
  if not public.global_hire_invitation_access(target) then raise insufficient_privilege; end if;
  select u.id,u.email,o.title into hire from public.applications a
    join public.opportunities o on (o.org_id,o.id)=(a.org_id,a.opportunity_id) and o.kind='careers'
    join global_private.corporate_employees e on e.application_id=a.id
    join global_private.career_hiring h on h.application_id=a.id and h.stage='onboarded' and h.accepted_at is not null
    join auth.users u on u.id=a.applicant_id and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
    where a.id=application and a.org_id=target for share of a,u;
  if not found or hire.id=auth.uid() or exists(select 1 from public.memberships where org_id=target and person_id=hire.id)
    then raise insufficient_privilege; end if;
  invitation:=public.global_staff_invite(target,hire.email,left(hire.title,100),'membership.only');
  insert into global_private.hire_invitations(invitation_id,application_id) values(invitation,application)
    on conflict(invitation_id) do nothing;
  if not exists(select 1 from global_private.hire_invitations where invitation_id=invitation and application_id=application)
    then raise exception 'Invitation already linked' using errcode='23505'; end if;
end $$;

create function global_private.guard_hire_acceptance() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='accepted' and exists(select 1 from global_private.hire_invitations where invitation_id=new.id)
    and not exists(select 1 from global_private.hire_invitations b join public.applications a on a.id=b.application_id
      where b.invitation_id=new.id and a.applicant_id=new.recipient and a.org_id=new.org_id)
    then raise insufficient_privilege; end if;
  return new;
end $$;
create trigger require_onboarded_identity before update of status on public.staff_invitations
  for each row execute function global_private.guard_hire_acceptance();
revoke all on function global_private.guard_hire_acceptance(),public.global_hire_invitation_access(uuid),public.global_invite_hire(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_hire_invitation_access(uuid),public.global_invite_hire(uuid,uuid) to authenticated;
commit;
