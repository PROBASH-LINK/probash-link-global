[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$bin=Join-Path ${env:ProgramFiles} 'PostgreSQL/17/bin'
$local=Join-Path $root '.local'
$data=Join-Path $local 'postgres'
$adminFile=Join-Path $local 'db-admin.password'
$runtime=Join-Path $local 'runtime.json'
$port=55435
function Run-Pg([string]$exe,[string[]]$arguments) {
 & (Join-Path $bin "$exe.exe") @arguments
 if($LASTEXITCODE -ne 0){throw "$exe failed ($LASTEXITCODE)"}
}
function New-Key { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant() }
New-Item -Force -ItemType Directory -Path $local | Out-Null
# Keep development credentials readable only by the workstation user.
$account=[Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls $local /inheritance:r /grant:r ("${account}:(OI)(CI)F") | Out-Null
if($LASTEXITCODE -ne 0){throw 'Could not restrict local development files'}
if(!(Test-Path (Join-Path $data 'PG_VERSION'))){
 if(Test-Path $data){throw 'Incomplete local cluster: inspect .local/postgres before recovery.'}
 if(!(Test-Path $adminFile)){[IO.File]::WriteAllText($adminFile,(New-Key))}
 Run-Pg 'initdb' @('-D',$data,'-U','global_dev_owner','--auth=scram-sha-256',"--pwfile=$adminFile",'--encoding=UTF8','--locale=C')
}
& (Join-Path $bin 'pg_ctl.exe') status -D $data | Out-Null
if($LASTEXITCODE -ne 0){
 Run-Pg 'pg_ctl' @('start','-D',$data,'-l',(Join-Path $local 'postgres.log'),'-o',"-h 127.0.0.1 -p $port",'-w')
}
$env:PGPASSWORD=[IO.File]::ReadAllText($adminFile)
$db=@('-X','--no-psqlrc','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',"$port",'-U','global_dev_owner','-d','postgres')
try {
 $actual=& (Join-Path $bin 'psql.exe') @db -Atc 'show data_directory'
 if($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($actual) -ne [IO.Path]::GetFullPath($data)){throw 'Unexpected database directory'}
 $state=& (Join-Path $bin 'psql.exe') @db -Atc "select to_regclass('auth.users') is not null"
 if($state -eq 'f'){Run-Pg 'psql' ($db+@('-1','-f',(Join-Path $PSScriptRoot 'local-auth-contract.sql')))}
 Run-Pg 'psql' ($db+@('-c','alter table auth.users add column if not exists email text'))
 Run-Pg 'psql' ($db+@('-c','create table if not exists global_local_migrations(version text primary key, digest text not null); alter table public.global_local_migrations enable row level security; revoke all on public.global_local_migrations from public,anon,authenticated'))
 foreach($file in Get-ChildItem (Join-Path $root 'supabase/migrations/*.sql') | Sort-Object Name){
  if($file.Name -notmatch '^[0-9]+_[a-z0-9_]+\.sql$'){throw 'Invalid migration name'}
  $digest=(Get-FileHash $file.FullName).Hash
  $old=& (Join-Path $bin 'psql.exe') @db -Atc "select digest from global_local_migrations where version='$($file.Name)'"
  if($old -and $old -ne $digest){throw "Applied migration changed: $($file.Name)"}
  if(!$old){
   $sql=[IO.File]::ReadAllText($file.FullName).Trim()
   if(!$sql.EndsWith('commit;')){throw 'Migration must end in commit;'}
   $sql=$sql.Substring(0,$sql.Length-7)+"insert into global_local_migrations values ('$($file.Name)','$digest'); commit;"
   $sql | & (Join-Path $bin 'psql.exe') @db -q
   if($LASTEXITCODE -ne 0){throw "Migration failed: $($file.Name)"}
  }
 }
 Run-Pg 'psql' ($db+@('-1','-f',(Join-Path $root 'supabase/seed.sql')))
 if(!(Test-Path $runtime)){
  $settings=@{password=(New-Key); throttle=(New-Key)} | ConvertTo-Json
  [IO.File]::WriteAllText($runtime,$settings)
 }
 $settings=Get-Content -Raw $runtime | ConvertFrom-Json
 if($settings.password -notmatch '^[a-f0-9]{64}$'){throw 'Invalid local password file'}
 $roleSql='do $$ begin if not exists(select 1 from pg_roles where rolname=''global_public_web'') then create role global_public_web login; end if; end $$;'
 $roleSql+="alter role global_public_web password '$($settings.password)'; grant anon to global_public_web; grant usage on schema global_private to global_public_web; grant execute on function global_private.contact_submit(uuid,text,text,text,text) to global_public_web;"
 $roleSql | & (Join-Path $bin 'psql.exe') @db -q
 if($LASTEXITCODE -ne 0){throw 'Could not prepare limited web role'}
 Write-Host 'Independent local PostgreSQL ready at 127.0.0.1:55435.'
} finally {Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue}