-- Run manually only in the Supabase SQL Editor for GLOBAL dev sbrgxhsbpvtatayizjbg.
-- Inactive QA tenants and unpublished openings only. This script creates no identities or access grants.
begin;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtext('probash global hosted storage qa v1'));

do $stage$
declare
  lane text;
  tenant uuid;
  tenant_code text;
  tenant_name text;
  opening_title text;
  opening_summary constant text := 'Hosted private Storage acceptance fixture v1. Do not publish.';
begin
  foreach lane in array array['alpha','bravo'] loop
    tenant_code := 'release-qa-' || lane;
    tenant_name := 'Synthetic QA ' || initcap(lane);
    opening_title := 'Synthetic QA opening ' || initcap(lane);

    insert into public.organizations(code, display_name, active, directory_visible)
    values (tenant_code, tenant_name, false, false)
    on conflict (code) do nothing;

    select id into tenant from public.organizations
    where code = tenant_code and display_name = tenant_name
      and not active and not directory_visible
    for update;

    if tenant is null
      or exists (select from public.memberships where org_id = tenant)
      or exists (select from public.entitlements where org_id = tenant)
    then
      raise exception 'QA organization % is not an isolated staging fixture', lane;
    end if;

    if not exists (select from public.opportunities where org_id = tenant) then
      insert into public.opportunities(org_id, kind, title, location, summary, published)
      values (tenant, 'jobs', opening_title, 'QA', opening_summary, false);
    end if;

    if (select count(*) from public.opportunities where org_id = tenant) <> 1
      or not exists (
        select from public.opportunities where org_id = tenant
          and kind = 'jobs' and title = opening_title and location = 'QA'
          and summary = opening_summary and not published and closes_at is null
      )
    then
      raise exception 'QA opening % is not an isolated staging fixture', lane;
    end if;
  end loop;
end
$stage$;

select o.code as qa_lane, not o.active and not o.directory_visible as private_organization,
       not j.published as unpublished_opening,
       (select count(*) from public.applications a where a.opportunity_id = j.id) as application_count
from public.organizations o
join public.opportunities j on j.org_id = o.id
where o.code in ('release-qa-alpha','release-qa-bravo')
order by o.code;
commit;
