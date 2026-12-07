param([switch]$WithSyntheticRecords)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$local=Join-Path $root '.local'
$bin=Join-Path ${env:ProgramFiles} 'PostgreSQL/17/bin'
$env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $local 'db-admin.password'))
$connection=@('-h','127.0.0.1','-p','55435','-U','global_dev_owner')
function Get-ArchiveDigest([string]$path) {
 $algorithm=[Security.Cryptography.SHA256]::Create()
 $stream=[IO.File]::OpenRead($path)
 try {return [BitConverter]::ToString($algorithm.ComputeHash($stream))}
 finally {$stream.Dispose(); $algorithm.Dispose()}
}
function Run-Postgres([string]$program,[string[]]$arguments){
 $result=& (Join-Path $bin "$program.exe") @arguments
 if($LASTEXITCODE -ne 0){throw "$program failed"}
 return $result
}
try {
 $actual=Run-Postgres 'psql' ($connection+@('-XAt','-d','postgres','-c','show data_directory'))
 if([IO.Path]::GetFullPath($actual) -ne [IO.Path]::GetFullPath((Join-Path $local 'postgres'))){throw 'Unrecognized source cluster'}
 $stamp=[DateTime]::UtcNow.ToString('yyyyMMddHHmmssffff')
 $target="global_recovery_$stamp"
 $folder=Join-Path $local 'recovery'
 New-Item -Force -ItemType Directory -Path $folder | Out-Null
 $backup=Join-Path $folder "$target.dump"
 Run-Postgres 'pg_dump' ($connection+@('-Fc','-d','postgres','-f',$backup))
 $source='postgres'
 if($WithSyntheticRecords){
  $source="global_fixture_$stamp"
  Run-Postgres 'createdb' ($connection+@('-T','template0',$source))
  Run-Postgres 'pg_restore' ($connection+@('--exit-on-error','--single-transaction','-d',$source,$backup))
  Run-Postgres 'psql' ($connection+@('-X','-q','-v','ON_ERROR_STOP=1','-d',$source,'-f',(Join-Path $PSScriptRoot 'recovery-sample.sql')))
  $backup=Join-Path $folder "$source.dump"
  Run-Postgres 'pg_dump' ($connection+@('-Fc','-d',$source,'-f',$backup))
 }
 $archiveDigest=(Get-ArchiveDigest $backup)
 Run-Postgres 'createdb' ($connection+@('-T','template0',$target))
 Run-Postgres 'pg_restore' ($connection+@('--exit-on-error','--single-transaction','-d',$target,$backup))
 $check=@"
select jsonb_build_array(
 (select jsonb_object_agg(version,digest) from global_local_migrations),
 (select count(*) from public.organizations),
 (select count(*) from public.opportunities),
 (select count(*) from global_private.contact_intake),
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relrowsecurity),
 (select count(*) from pg_policies where schemaname='public'),
 has_table_privilege('global_public_web','public.applications','SELECT'),
 has_function_privilege('anon','public.global_approve(uuid)','EXECUTE'),
 (select jsonb_object_agg(kind,fingerprint) from (
   select kind, encode(sha256(convert_to(string_agg(digest,'' order by digest),'UTF8')),'hex') as fingerprint
   from (
     select kind, encode(sha256(convert_to(record::text,'UTF8')),'hex') as digest
     from (
       select 'auth' as kind, jsonb_build_array(id,email_confirmed_at,banned_until) as record from auth.users
       union all select 'office',to_jsonb(r) from public.executive_assignments r
       union all select 'membership',to_jsonb(r) from public.memberships r
       union all select 'permission',to_jsonb(r) from public.permission_grants r
       union all select 'application',to_jsonb(r) from public.applications r
       union all select 'activity',to_jsonb(r) from public.activity_log r
     ) records
   ) digests group by kind
 ) classes)
)
"@
 $baseline=Run-Postgres 'psql' ($connection+@('-XAt','-d',$source,'-c',$check))
 $restored=Run-Postgres 'psql' ($connection+@('-XAt','-d',$target,'-c',$check))
 if((Get-ArchiveDigest $backup) -ne $archiveDigest){throw 'Backup archive changed during verification'}
 if($restored -ne $baseline){throw 'Restored schema, privileges or fingerprints differ; retain restore for inspection'}
 if($WithSyntheticRecords){
  $measure="select count(distinct m.person_id) from public.organizations o join public.memberships m on m.org_id=o.id join public.permission_grants g using(org_id,person_id) join public.applications a on a.org_id=o.id and a.applicant_id=m.person_id join public.activity_log l on l.org_id=o.id and l.actor=m.person_id and l.resource=a.id join auth.users u on u.id=m.person_id where o.code like 'restore-qa-%' and l.event='qa.restore_sample'"
  $verified=Run-Postgres 'psql' ($connection+@('-XAt','-d',$target,'-c',$measure))
  if([int]$verified -lt 2){throw 'Restored QA ownership chains are incomplete'}
  Write-Host 'Two synthetic identity, organization, application, permission and audit chains restored.'
 }
 Write-Host "Native PostgreSQL restore verified: $target. Archive SHA-256 and identity, office, membership, grant, application and audit record fingerprints matched. Archive retained under .local/recovery."
} finally {Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}
