-- Read-only cleanup inventory for GLOBAL dev sbrgxhsbpvtatayizjbg.
-- Run after acceptance. Review the exact object and record inventory before approving any removal.
begin read only;
with lanes(code, display_name, opening_title) as (
  values
    ('release-qa-alpha','Synthetic QA Alpha','Synthetic QA opening Alpha'),
    ('release-qa-bravo','Synthetic QA Bravo','Synthetic QA opening Bravo')
), fixture as (
  select l.code, o.id as org_id, o.active, o.directory_visible, j.id as opening_id, j.published
  from lanes l
  left join public.organizations o on o.code=l.code and o.display_name=l.display_name
  left join public.opportunities j on j.org_id=o.id and j.kind='jobs' and j.title=l.opening_title
    and j.summary='Hosted private Storage acceptance fixture v1. Do not publish.'
), applications as (
  select f.code, a.id, a.applicant_id, a.opportunity_id=f.opening_id
    and a.statement='Hosted private Storage acceptance fixture v1. Synthetic applicant.' as staged
  from fixture f join public.applications a on a.org_id=f.org_id
)
select f.code as qa_lane, f.org_id is not null and f.opening_id is not null as exact_fixture,
       not f.active and not f.directory_visible and not f.published as private_draft,
       (select count(*) from public.opportunities j where j.org_id=f.org_id and j.id is distinct from f.opening_id) as other_openings,
       (select count(*) from public.organization_registrations r where r.org_id=f.org_id) as registrations,
       (select count(*) from public.memberships m where m.org_id=f.org_id) as memberships,
       (select count(*) from public.entitlements e where e.org_id=f.org_id) as entitlements,
       (select count(*) from global_private.executive_reports r where r.org_id=f.org_id) as executive_reports,
       (select count(*) from applications a where a.code=f.code and a.staged) as staged_applications,
       (select count(*) from applications a where a.code=f.code and a.staged is not true) as other_applications,
       (select count(*) from global_private.application_document_versions d
          join applications a on a.id=d.application_id where a.code=f.code) as document_versions,
       (select count(*) from storage.objects s
          join applications a on (split_part(s.name,'/',1),split_part(s.name,'/',2))=(a.applicant_id::text,a.id::text)
          where a.code=f.code and s.bucket_id='global-private-applications') as private_objects,
       (select count(*) from public.activity_log e where e.org_id=f.org_id) as audit_rows_to_keep
from fixture f
order by f.code;
rollback;
