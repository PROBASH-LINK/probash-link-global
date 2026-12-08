-- Aggregate receipt for ORIGINAL Central. Run via a project-bound, read-only
-- connection to qxuxaymcsrjpzjserwzd after the owner confirms the source.
-- Counts describe native table populations, before eligibility or deduplication.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '30s';
set local lock_timeout = '3s';
set local timezone = 'UTC';

do $guard$
begin
  if to_regclass('public.app_memberships') is null
     or to_regclass('ayman.passport_list') is null
     or to_regnamespace('global_private') is not null then
    raise exception 'Expected ORIGINAL Central business schema';
  end if;
end
$guard$;

select transaction_timestamp() as observed_at_utc;

select *
from (
  values
    ('alislah', (select count(*) from public.staff_list),
      (select count(*) from public.passport_list), (select count(*) from public.money_receipts)),
    ('srp', (select count(*) from srp.staff_list),
      (select count(*) from srp.passport_list), (select count(*) from srp.money_receipts)),
    ('thawabet', (select count(*) from thawabet.staff_list),
      (select count(*) from thawabet.passport_list), (select count(*) from thawabet.money_receipts)),
    ('mahmuda', (select count(*) from mahmuda.staff_list),
      (select count(*) from mahmuda.passport_list), (select count(*) from mahmuda.money_receipts)),
    ('ayman', (select count(*) from ayman.staff_list),
      (select count(*) from ayman.passport_list), (select count(*) from ayman.money_receipts))
) as counts(organization, native_staff_rows, native_passport_rows, native_receipt_rows)
order by organization;

-- This is the historic management subset, not the approved ordinary cohort.
select count(*) as management_staff_mappings,
       count(*) filter (where u.id is null) as missing_auth_mappings,
       count(distinct m.user_id) filter (
         where m.active and m.verified_at is not null
           and m.verified_by is not null and u.id is not null
       ) as distinct_verified_active_auth_subjects
from public.app_memberships m
left join auth.users u on u.id = m.user_id
where m.portal = 'management'
  and m.legacy_table = 'staff_list';

-- Report the columns available for a subsequent private eligibility and Finance
-- reconciliation query. An absent field needs an owner-confirmed source, not zero.
select c.table_schema as business_schema,c.table_name,array_agg(c.column_name::text order by c.column_name) as known_control_columns
from information_schema.columns c
where c.table_schema in ('public','srp','thawabet','mahmuda','ayman')
  and c.table_name in ('staff_list','passport_list','money_receipts')
  and c.column_name in ('id','passport_id','status','active','created_at','updated_at','paid_at','transaction_date',
    'amount','currency','balance','due','refund','receipt_no')
group by c.table_schema,c.table_name
order by c.table_schema,c.table_name;

rollback;
