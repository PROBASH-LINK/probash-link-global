[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
if ((Resolve-Path $root).Path -ne 'D:\PROBASH-LINK-GLOBAL') { throw 'Unexpected project workspace' }
$local = Join-Path $root '.local'
$bin = Join-Path $env:ProgramFiles 'PostgreSQL/17/bin'
$database = 'global_release_qa_bbd6bfa'
$connection = @('-w','-h','127.0.0.1','-p','55435','-U','global_dev_owner')
function Invoke-Pg([string]$name,[string[]]$arguments) {
  $output = & (Join-Path $bin ($name + '.exe')) @arguments
  if ($LASTEXITCODE -ne 0) { throw "$name failed" }
  return $output
}
function Read-QA([string]$db,[string]$sql) {
  Invoke-Pg 'psql' ($connection + @('-XAt','-v','ON_ERROR_STOP=1','-d',$db,'-c',$sql))
}
$priorPassword = $env:PGPASSWORD
try {
  $env:PGPASSWORD = [IO.File]::ReadAllText((Join-Path $local 'db-admin.password'))
  $cluster = Read-QA 'postgres' 'show data_directory'
  if ([IO.Path]::GetFullPath($cluster) -ne (Resolve-Path (Join-Path $local 'postgres')).Path) { throw 'Unexpected local database cluster' }
  $exists = Read-QA 'postgres' "select exists(select from pg_database where datname='$database')"
  if ($exists -eq 'f') {
    Invoke-Pg 'createdb' ($connection + @('-T','template0',$database))
    Read-QA 'postgres' "comment on database $database is 'GLOBAL isolated QA bbd6bfa'" | Out-Null
  }
  $owned = Read-QA 'postgres' "select pg_get_userbyid(datdba)=current_user and shobj_description(oid,'pg_database')='GLOBAL isolated QA bbd6bfa' from pg_database where datname='$database'"
  if ($owned -ne 't') { throw 'Existing database is not the marked local QA database' }
  Read-QA 'postgres' "revoke connect on database $database from public" | Out-Null
  $blank = Read-QA $database "select not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname not like 'pg_%' and n.nspname <> 'information_schema')"
  if ($blank -eq 't') {
    $archive = Join-Path $local ('qa-schema-' + [guid]::NewGuid().ToString('N') + '.dump')
    Invoke-Pg 'pg_dump' ($connection + @('--schema-only','-Fc','-d','postgres','-f',$archive))
    Invoke-Pg 'pg_restore' ($connection + @('--exit-on-error','--single-transaction','-d',$database,$archive))
  }
  $staged = Read-QA $database "select count(*) from public.activity_log where event='qa.release.staged'"
  if ($staged -eq '0') {
    $sql = @'
begin;
do $seed$
declare
  lane text;
  person uuid;
  tenant uuid;
  listing uuid;
  application uuid;
begin
  if current_database() <> 'global_release_qa_bbd6bfa'
     or exists (select from auth.users) or exists (select from public.organizations)
     or exists (select from public.applications) or exists (select from public.activity_log)
  then raise exception 'Seeding requires the empty dedicated release QA database'; end if;
  foreach lane in array array['alpha','bravo'] loop
    person := gen_random_uuid();
    insert into auth.users(id,email) values (person,'release-qa-'||lane||'@example.invalid');
    insert into public.organizations(code,display_name)
      values ('release-qa-'||lane,'Synthetic QA '||initcap(lane)) returning id into tenant;
    insert into public.opportunities(org_id,kind,title,location,summary)
      values (tenant,'jobs','Synthetic QA opening '||initcap(lane),'QA','Unpublished acceptance fixture') returning id into listing;
    insert into public.applications(org_id,opportunity_id,applicant_id,statement)
      values (tenant,listing,person,'Synthetic QA application for the '||lane||' organization.') returning id into application;
    insert into public.activity_log(actor,org_id,event,resource) values (person,tenant,'qa.release.staged',application);
  end loop;
end $seed$;
commit;
'@
    Read-QA $database $sql | Out-Null
  }
  $proof = @'
select jsonb_agg(jsonb_build_object('lane',o.code,'organization',o.id,'opening',j.id,'application',a.id,'applicant',u.id) order by o.code)
from public.organizations o join public.opportunities j on j.org_id=o.id
join public.applications a on a.org_id=o.id and a.opportunity_id=j.id
join auth.users u on u.id=a.applicant_id
join public.activity_log l on l.org_id=o.id and l.actor=u.id and l.resource=a.id and l.event='qa.release.staged'
where o.code in ('release-qa-alpha','release-qa-bravo') and u.email=(o.code||'@example.invalid')
and not o.active and not o.directory_visible and not j.published and u.email_confirmed_at is null
and not exists(select from public.memberships m where m.person_id=u.id and m.active)
and not exists(select from public.permission_grants g where g.person_id=u.id)
and not exists(select from public.executive_assignments e where e.person_id=u.id);
'@
  $rows = @(ConvertFrom-Json -InputObject (Read-QA $database $proof))
  foreach ($field in @('lane','organization','opening','application','applicant')) {
    if ($rows.Count -ne 2 -or @($rows | ForEach-Object { $_.$field } | Sort-Object -Unique).Count -ne 2) {
      throw "Expected two distinct verified fixture values for $field"
    }
  }
  $manifest = Join-Path $local 'release-qa-bbd6bfa.json'
  [IO.File]::WriteAllText($manifest,([ordered]@{environment='local-native-only';database=$database;fixtures=$rows} | ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
  Write-Host 'Prepared two independent applicants, organizations, unpublished openings and applications. Zero confirmed accounts, active memberships, grants or executive offices. Local manifest saved.'
} finally {
  $env:PGPASSWORD = $priorPassword
}
