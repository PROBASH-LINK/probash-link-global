begin;

alter table global_private.subscription_offers add column storage_byte_limit bigint
  check (storage_byte_limit between 0 and 9007199254740991);

create function public.global_subscription_offer_with_storage(
  code text, revision text, title text, term text, days integer, price numeric, money text,
  package text[], proof text, seats integer, branches integer, storage_bytes bigint
) returns uuid language plpgsql security definer set search_path='' as $$
declare item uuid;
begin
  item := public.global_subscription_offer_with_limits(code,revision,title,term,days,price,money,package,proof,seats,branches);
  update global_private.subscription_offers set storage_byte_limit=storage_bytes where id=item;
  return item;
end $$;

create or replace function public.global_subscription_catalog() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'plan',plan,'version',version,'period',period,'days',trial_days,
    'amount',amount::text,'currency',currency,'modules',modules,'seats',seat_limit,'branches',branch_limit,'storageBytes',storage_byte_limit::text)
    order by label,period,version),'[]'::jsonb)
  from global_private.subscription_offers where published_at is not null and ended_at is null
$$;

create or replace function public.global_subscription_terms_desk(target uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb := public.global_subscription_desk(target);
begin
  return desk || jsonb_build_object(
    'drafts',(select coalesce(jsonb_agg(x || jsonb_build_object('seats',o.seat_limit,'branches',o.branch_limit,'storageBytes',o.storage_byte_limit::text) order by pos),'[]')
      from jsonb_array_elements(desk->'drafts') with ordinality d(x,pos)
      join global_private.subscription_offers o on o.id=(x->>'id')::uuid),
    'requests',(select coalesce(jsonb_agg(x || jsonb_build_object('seats',o.seat_limit,'branches',o.branch_limit,'storageBytes',o.storage_byte_limit::text) order by pos),'[]')
      from jsonb_array_elements(desk->'requests') with ordinality d(x,pos)
      join global_private.subscription_requests r on r.id=(x->>'id')::uuid
      join global_private.subscription_offers o on o.id=r.offer)
  );
end $$;

create or replace function global_private.check_capacity_agreement() returns trigger
language plpgsql security definer set search_path='' as $$
declare terms global_private.subscription_offers;
begin
  select * into strict terms from global_private.subscription_offers where id=new.offer;
  if terms.seat_limit is null and terms.branch_limit is null and terms.storage_byte_limit is null then return new; end if;
  perform global_private.lock_subscription_capacity(new.org_id);
  if exists (
    select 1 from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
    where r.org_id=new.org_id and r.id<>new.id and r.state='active'
      and r.start_at<new.end_at and new.start_at<r.end_at and
      ((o.seat_limit is not null and terms.seat_limit is not null and o.seat_limit<>terms.seat_limit)
       or (o.branch_limit is not null and terms.branch_limit is not null and o.branch_limit<>terms.branch_limit)
       or (o.storage_byte_limit is not null and terms.storage_byte_limit is not null and o.storage_byte_limit<>terms.storage_byte_limit))
  ) then raise exception 'Overlapping agreements specify conflicting organization ceilings' using errcode='23514'; end if;
  return new;
end $$;

-- Only additional documents for new intake are subject to refusal. Existing applications,
-- applications under review, processing custody and employment cases retain evidence access.
create function global_private.intake_byte_limit(a public.applications) returns bigint
language sql stable security definer set search_path='' as $$
  select case when a.status='submitted' and a.created_at>=min(r.start_at)
    and not exists(select 1 from public.processing_cases c where c.application_id=a.id)
    and not exists(select 1 from public.employment_cases c where c.application_id=a.id)
    then min(o.storage_byte_limit) end
  from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
  where r.org_id=a.org_id and r.state='active' and r.start_at<=statement_timestamp() and statement_timestamp()<r.end_at
    and o.storage_byte_limit is not null
$$;

-- Storage supplies the authoritative size. The upload permission probe can supply only
-- contentLength. For the object being probed, reserve the bucket's full per-file maximum
-- when neither value is available. Unknown sizes in the existing inventory block growth.
create function global_private.storage_size(metadata jsonb) returns numeric
language sql immutable set search_path='' as $$
  select case when metadata->>'size' ~ '^[0-9]{1,20}$' then (metadata->>'size')::numeric
    when metadata->>'contentLength' ~ '^[0-9]{1,20}$' then (metadata->>'contentLength')::numeric end
$$;
create function global_private.document_fits(target uuid, ceiling bigint, additional numeric, object_name text)
returns boolean language sql stable security definer set search_path='' as $$
  select count(*)=count(global_private.storage_size(o.metadata))
    and coalesce(sum(global_private.storage_size(o.metadata)),0)+additional<=ceiling
  from public.applications a join storage.objects o on o.bucket_id='global-private-applications'
    and split_part(o.name,'/',1)=a.applicant_id::text and split_part(o.name,'/',2)=a.id::text
  where a.org_id=target and array_length(string_to_array(o.name,'/'),1)=3
    and split_part(o.name,'/',3)<>'' and o.name is distinct from object_name
$$;

create function public.global_application_upload_allowed(item uuid, additional bigint) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare a public.applications; ceiling bigint;
begin
  select * into a from public.applications where id=item and applicant_id=auth.uid();
  if not found or not coalesce(global_private.verified(),false) then raise insufficient_privilege; end if;
  if additional is null or additional not between 1 and 5242880 then return false; end if;
  ceiling:=global_private.intake_byte_limit(a);
  if ceiling is null then return true; end if;
  return global_private.document_fits(a.org_id,ceiling,additional,null);
end $$;

create function global_private.check_document_growth() returns trigger
language plpgsql security definer set search_path='' as $$
declare a public.applications; ceiling bigint; bytes numeric;
begin
  select * into a from public.applications
  where id::text=split_part(new.name,'/',2) and applicant_id::text=split_part(new.name,'/',1);
  if not found then return null; end if;
  bytes:=global_private.storage_size(new.metadata);
  if tg_op='UPDATE' then
    if old.bucket_id=new.bucket_id and old.name=new.name and bytes<=global_private.storage_size(old.metadata)
      then return null; end if;
  end if;
  perform global_private.lock_subscription_capacity(a.org_id);
  ceiling:=global_private.intake_byte_limit(a);
  if ceiling is null then return null; end if;
  if bytes is null then
    select file_size_limit into bytes from storage.buckets where id=new.bucket_id;
  end if;
  if bytes is null or not global_private.document_fits(a.org_id,ceiling,bytes,new.name) then
    raise exception 'Contract storage capacity reached' using errcode='23514';
  end if;
  return null;
end $$;
create trigger global_contract_document_growth after insert or update of metadata,name,bucket_id on storage.objects
  for each row when (new.bucket_id='global-private-applications') execute function global_private.check_document_growth();

revoke all on function global_private.intake_byte_limit(public.applications),global_private.storage_size(jsonb),
  global_private.document_fits(uuid,bigint,numeric,text),global_private.check_document_growth(),
  public.global_application_upload_allowed(uuid,bigint),
  public.global_subscription_offer_with_storage(text,text,text,text,integer,numeric,text,text[],text,integer,integer,bigint)
  from public,anon,authenticated;
grant execute on function public.global_application_upload_allowed(uuid,bigint),
  public.global_subscription_offer_with_storage(text,text,text,text,integer,numeric,text,text[],text,integer,integer,bigint) to authenticated;
commit;
