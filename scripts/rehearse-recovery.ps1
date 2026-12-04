$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$local=Join-Path $root '.local'
$bin=Join-Path ${env:ProgramFiles} 'PostgreSQL/17/bin'
$env:PGPASSWORD=[IO.File]::ReadAllText((Join-Path $local 'db-admin.password'))
$connection=@('-h','127.0.0.1','-p','55435','-U','global_dev_owner')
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
 has_function_privilege('anon','public.global_approve(uuid)','EXECUTE')
)
"@
 $baseline=Run-Postgres 'psql' ($connection+@('-XAt','-d','postgres','-c',$check))
 $restored=Run-Postgres 'psql' ($connection+@('-XAt','-d',$target,'-c',$check))
 if($restored -ne $baseline){throw 'Restored schema or counts differ; retain restore for inspection'}
 Write-Host "Native PostgreSQL restore verified: $target. Archive retained under .local/recovery."
} finally {Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}