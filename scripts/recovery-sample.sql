-- Execute only inside the private recovery rehearsal clone.
begin;
do $$
declare
  person uuid;
  tenant uuid;
  opening uuid;
  application uuid;
  designation text;
begin
  if current_database() !~ '^global_fixture_[0-9]+$' then
    raise exception 'A dedicated recovery fixture database is required';
  end if;
  foreach designation in array array['MD','DMD'] loop
    person := gen_random_uuid();
    tenant := gen_random_uuid();
    opening := gen_random_uuid();
    insert into auth.users(id,email_confirmed_at) values(person, now());
    insert into public.organizations(id,code,display_name,active)
      values(tenant,'restore-qa-' || tenant,'Synthetic recovery organization',true);
    insert into public.memberships(org_id,person_id,active) values(tenant,person,true);
    insert into public.permission_grants(org_id,person_id,permission) values(tenant,person,'recruitment.review');
    insert into public.executive_assignments(person_id,office,active) values(person,designation,true)
      on conflict (office) do nothing;
    insert into public.opportunities(id,org_id,kind,title,location,summary)
      values(opening,tenant,'jobs','Synthetic recovery position','QA','Isolated recovery verification');
    insert into public.applications(org_id,opportunity_id,applicant_id,statement)
      values(tenant,opening,person,'Synthetic recovery application') returning id into application;
    insert into public.activity_log(actor,org_id,event,resource)
      values(person,tenant,'qa.restore_sample',application);
  end loop;
end $$;
commit;
