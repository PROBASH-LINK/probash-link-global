begin;

create table global_private.application_document_versions (
  application_id uuid not null references public.applications,
  series uuid not null,
  revision integer not null check (revision >= 1),
  file_name text not null check (file_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|png|jpg)$'),
  title text not null check (length(title) between 2 and 80),
  note text not null check (length(note) between 4 and 180),
  actor uuid not null references auth.users,
  recorded_at timestamptz not null default now(),
  primary key (application_id,series,revision),
  unique (application_id,file_name)
);
alter table global_private.application_document_versions enable row level security;
revoke all on global_private.application_document_versions from public,anon,authenticated;

create function public.global_document_version(item uuid, previous_file text, next_file text, document_title text, reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
  app public.applications;
  current_version global_private.application_document_versions;
  existing global_private.application_document_versions;
  doc_series uuid;
begin
  if not global_private.verified() then raise insufficient_privilege; end if;
  select * into app from public.applications where id=item and applicant_id=auth.uid() for update;
  if not found then raise insufficient_privilege; end if;
  if previous_file is null or next_file is null or previous_file=next_file
    or previous_file !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|png|jpg)$'
    or next_file !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|png|jpg)$'
    or document_title is null or length(trim(document_title)) not between 2 and 80
    or reason is null or length(trim(reason)) not between 4 and 180 then raise check_violation; end if;
  if (select count(*) from storage.objects o where o.bucket_id='global-private-applications'
    and o.name in (auth.uid()::text||'/'||item::text||'/'||previous_file,auth.uid()::text||'/'||item::text||'/'||next_file)) <> 2
    then raise insufficient_privilege; end if;
  select * into current_version from global_private.application_document_versions where application_id=item and file_name=previous_file;
  select * into existing from global_private.application_document_versions where application_id=item and file_name=next_file;
  if existing.series is not null then
    if existing.series=current_version.series and existing.revision=current_version.revision+1
      and existing.title=trim(document_title) and existing.note=trim(reason) then return; end if;
    raise check_violation;
  end if;
  if current_version.series is null then
    doc_series:=gen_random_uuid();
    insert into global_private.application_document_versions(application_id,series,revision,file_name,title,note,actor)
      values(item,doc_series,1,previous_file,trim(document_title),'Original file',auth.uid());
  else
    doc_series:=current_version.series;
    if current_version.title<>trim(document_title) or exists(select from global_private.application_document_versions
      where application_id=item and series=doc_series and revision>current_version.revision) then raise check_violation; end if;
  end if;
  insert into global_private.application_document_versions(application_id,series,revision,file_name,title,note,actor)
    values(item,doc_series,coalesce(current_version.revision,1)+1,next_file,trim(document_title),trim(reason),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),app.org_id,'application.document_revised',doc_series);
end $$;

create function public.global_document_versions(item uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.verified() or not exists(select from public.applications where id=item and applicant_id=auth.uid())
    then raise insufficient_privilege; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('series',series,'revision',revision,'name',file_name,
    'title',title,'note',note,'recorded',recorded_at) order by series,revision desc)
    from global_private.application_document_versions where application_id=item),'[]'::jsonb);
end $$;
revoke all on function public.global_document_version(uuid,text,text,text,text),public.global_document_versions(uuid) from public,anon,authenticated;
grant execute on function public.global_document_version(uuid,text,text,text,text),public.global_document_versions(uuid) to authenticated;
commit;
