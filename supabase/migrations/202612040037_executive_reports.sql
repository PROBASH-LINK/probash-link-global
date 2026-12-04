begin;
create table global_private.executive_reports (
  id uuid primary key, org_id uuid not null references public.organizations, first_day date not null,
  last_day date not null check(last_day>=first_day), generated_by uuid not null references auth.users,
  generated_at timestamptz not null default now(), metrics jsonb not null
);
create index executive_reports_recent on global_private.executive_reports(org_id,generated_at desc);
alter table global_private.executive_reports enable row level security;
revoke all on global_private.executive_reports from public,anon,authenticated;

create function public.global_create_executive_report(target uuid,first_day date,last_day date,attempt uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare start_at timestamptz; until_at timestamptz; snapshot jsonb; prior global_private.executive_reports;
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  if attempt is null or first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day)
    or last_day<first_day or last_day>(now() at time zone 'UTC')::date or last_day-first_day>365
    then raise exception 'Invalid UTC reporting period' using errcode='22023'; end if;
  perform 1 from public.organizations where id=target and active for share;
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,37));
  select * into prior from global_private.executive_reports where id=attempt;
  if found then
    if (prior.org_id,prior.first_day,prior.last_day,prior.generated_by) is distinct from (target,first_day,last_day,auth.uid())
      then raise insufficient_privilege; end if;
    return prior.id;
  end if;
  start_at:=first_day::timestamp at time zone 'UTC';
  until_at:=(last_day+1)::timestamp at time zone 'UTC';
  select jsonb_build_object(
    'leads',(select count(*) from public.crm_leads where org_id=target and created_at>=start_at and created_at<until_at),
    'successful',(select count(*) from public.employment_cases where owner_org=target and status='closed_successfully' and closed_at>=start_at and closed_at<until_at),
    'resolved',(select count(*) from public.employment_cases where owner_org=target and status='closed_with_resolution' and closed_at>=start_at and closed_at<until_at),
    'disputes',(select count(*) from public.case_disputes d join public.employment_cases c on c.id=d.case_id where c.owner_org=target and d.created_at>=start_at and d.created_at<until_at),
    'ledger',coalesce((select jsonb_agg(to_jsonb(t) order by t.currency,t.book) from (
      select currency,book,count(*) as entries,sum(amount)::text as net from public.finance_entries where org_id=target and reconciled_at>=start_at and reconciled_at<until_at group by currency,book
    ) t),'[]'::jsonb)) into snapshot;
  insert into global_private.executive_reports values(attempt,target,first_day,last_day,auth.uid(),now(),snapshot);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'executive.report_saved',attempt);
  return attempt;
end $$;

create function public.global_executive_reports(target uuid,selected uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(global_private.executive(),false) or not exists(select 1 from public.organizations where id=target and active) then raise insufficient_privilege; end if;
  if selected is not null and not exists(select 1 from global_private.executive_reports where id=selected and org_id=target) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.generated_at desc,r.id),'[]'::jsonb) from (
    select id,first_day,last_day,generated_at,case when id=selected then metrics end as metrics
    from global_private.executive_reports where org_id=target and (selected is null or id=selected)
    order by generated_at desc,id limit 30
  ) r);
end $$;
revoke all on function public.global_create_executive_report(uuid,date,date,uuid), public.global_executive_reports(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_create_executive_report(uuid,date,date,uuid), public.global_executive_reports(uuid,uuid) to authenticated;
commit;
