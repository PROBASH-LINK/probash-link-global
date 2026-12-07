-- Run manually only in GLOBAL dev sbrgxhsbpvtatayizjbg after both designated QA users sign in.
-- Enter the confirmed ordinary Auth UUID for each lane. Never enter passwords or session tokens here.
begin;
set local lock_timeout = '3s';
set local plg.qa_alpha_owner = '';
set local plg.qa_bravo_owner = '';
select pg_advisory_xact_lock(hashtext('probash global hosted storage qa v1'));

do $bind$
declare
  alpha_owner uuid := nullif(current_setting('plg.qa_alpha_owner'), '')::uuid;
  bravo_owner uuid := nullif(current_setting('plg.qa_bravo_owner'), '')::uuid;
  lane text;
  person uuid;
  tenant uuid;
  opening uuid;
  fixture_statement constant text := 'Hosted private Storage acceptance fixture v1. Synthetic applicant.';
begin
  if alpha_owner is null or bravo_owner is null or alpha_owner = bravo_owner then
    raise exception 'Two separate designated QA account UUIDs are required';
  end if;

  foreach lane in array array['alpha','bravo'] loop
    person := case lane when 'alpha' then alpha_owner else bravo_owner end;

    if not exists (
      select from auth.users u where u.id = person and u.role = 'authenticated'
        and u.email_confirmed_at is not null and u.last_sign_in_at is not null
        and (u.banned_until is null or u.banned_until <= now())
    )
      or exists (select from public.executive_assignments e where e.person_id = person)
      or exists (select from public.memberships m where m.person_id = person and m.active)
      or exists (select from public.permission_grants g where g.person_id = person)
    then
      raise exception 'A signed-in, verified, ordinary QA user is required for %', lane;
    end if;

    select o.id, j.id into tenant, opening
    from public.organizations o join public.opportunities j on j.org_id = o.id
    where o.code = 'release-qa-' || lane and o.display_name = 'Synthetic QA ' || initcap(lane)
      and not o.active and not o.directory_visible and not j.published
      and j.kind = 'jobs' and j.title = 'Synthetic QA opening ' || initcap(lane)
      and j.summary = 'Hosted private Storage acceptance fixture v1. Do not publish.'
    for update of o, j;

    if opening is null
      or (select count(*) from public.opportunities where org_id = tenant) <> 1
      or exists (select from public.memberships where org_id = tenant)
      or exists (select from public.entitlements where org_id = tenant)
      or exists (select from public.applications a where a.applicant_id = person and a.opportunity_id <> opening)
      or exists (
        select from public.applications a where a.opportunity_id = opening
          and (a.applicant_id <> person or a.statement <> fixture_statement)
      )
    then
      raise exception 'Synthetic QA application ownership conflicts for %', lane;
    end if;

    insert into public.applications(org_id, opportunity_id, applicant_id, statement)
    values (tenant, opening, person, fixture_statement)
    on conflict (opportunity_id, applicant_id) do nothing;
  end loop;
end
$bind$;

select o.code as qa_lane, a.id as application_id
from public.organizations o
join public.applications a on a.org_id = o.id
where (o.code = 'release-qa-alpha' and a.applicant_id = current_setting('plg.qa_alpha_owner')::uuid)
   or (o.code = 'release-qa-bravo' and a.applicant_id = current_setting('plg.qa_bravo_owner')::uuid)
order by o.code;
commit;
