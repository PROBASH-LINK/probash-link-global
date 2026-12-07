begin;
create table global_private.brand_requests (
 id uuid primary key, org_id uuid not null references public.organizations, hostname text not null,
 label text not null check(length(label) between 3 and 80), maker uuid not null references auth.users,
 token uuid not null default gen_random_uuid(), requested timestamptz not null default now(),
 reviewer uuid references auth.users, decision text check(decision in('published','declined')), evidence text check(length(evidence) between 4 and 180),
 verified_until timestamptz, retired timestamptz, check(maker<>reviewer),
 check(hostname=lower(hostname) and length(hostname)<=253 and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
 and hostname !~ '(^|\.)(localhost|local|internal|invalid|test|supabase\.co|supabase\.com|vercel\.app|github\.io)$')
);
create unique index brand_live_hostname on global_private.brand_requests(org_id,hostname) where decision='published' and retired is null;
alter table global_private.brand_requests enable row level security;
revoke all on global_private.brand_requests from public,anon,authenticated;

create function public.global_brand_request(target uuid,attempt uuid,domain_name text,brand_label text) returns void language plpgsql security definer set search_path='' as $$
declare old global_private.brand_requests;
begin
 if not global_private.allowed(target,'M25','brand.manage') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,81));
 select * into old from global_private.brand_requests where id=attempt;
 if found then
  if (old.org_id,old.maker,old.hostname,old.label) is not distinct from(target,auth.uid(),lower(trim(domain_name)),trim(brand_label)) then return; end if;
  raise unique_violation;
 end if;
 insert into global_private.brand_requests(id,org_id,hostname,label,maker) values(attempt,target,lower(trim(domain_name)),trim(brand_label),auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'brand.requested',attempt);
end $$;
create function public.global_brand_review(target uuid,item uuid,choice text,proof text) returns void language plpgsql security definer set search_path='' as $$
declare r global_private.brand_requests;
begin
 if not global_private.allowed(target,'M25','brand.verify') or (auth.jwt()->>'aal') is distinct from 'aal2' or proof is null or length(trim(proof)) not between 4 and 180 then raise insufficient_privilege; end if;
 select * into r from global_private.brand_requests where org_id=target and id=item and maker<>auth.uid() for update;
 if not found then raise insufficient_privilege; end if;
 if choice='withdraw' and r.decision='published' then
  if r.retired is not null then return; end if;
  update global_private.brand_requests set retired=clock_timestamp() where id=item;
 elsif choice in('published','declined') then
  if r.decision is not null then
   if (r.decision,r.reviewer,r.evidence) is not distinct from(choice,auth.uid(),trim(proof)) then return; end if;
   raise check_violation;
  end if;
  if r.requested<now()-interval '7 days' then raise check_violation; end if;
  if choice='published' then
   perform pg_advisory_xact_lock(hashtextextended(r.hostname,81));
   update global_private.brand_requests set retired=clock_timestamp() where hostname=r.hostname and retired is null and decision='published'
   and org_id=target;
  end if;
  update global_private.brand_requests set reviewer=auth.uid(),decision=choice,evidence=trim(proof),
    verified_until=case when choice='published' then now()+interval '30 days' end where id=item;
 else raise check_violation; end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'brand.'||choice,item);
end $$;
create function public.global_brand_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manage boolean:=global_private.allowed(target,'M25','brand.manage'); verify boolean:=global_private.allowed(target,'M25','brand.verify');
begin
 if not(manage or verify) then raise insufficient_privilege; end if;
 return jsonb_build_object('manage',manage,'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'host',hostname,'label',label,'token',token,
 'state',case when retired is not null then 'withdrawn' when verified_until<=now() then 'expired' when decision is null and requested<now()-interval '7 days' then 'expired' else coalesce(decision,'pending') end,
 'review',verify and maker<>auth.uid(),'until',verified_until) order by requested desc),'[]') from global_private.brand_requests where org_id=target));
end $$;
create function public.global_brand_lookup(domain_name text) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('label',b.label,'token',b.token) order by b.id),'[]'::jsonb) from global_private.brand_requests b join public.organizations o on o.id=b.org_id and o.active
 join public.entitlements e on e.org_id=b.org_id and e.module='M25' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
 where b.hostname=domain_name and b.decision='published' and b.retired is null and b.verified_until>now()
$$;
revoke all on function public.global_brand_request(uuid,uuid,text,text),public.global_brand_review(uuid,uuid,text,text),public.global_brand_desk(uuid),public.global_brand_lookup(text) from public,anon,authenticated;
grant execute on function public.global_brand_request(uuid,uuid,text,text),public.global_brand_review(uuid,uuid,text,text),public.global_brand_desk(uuid) to authenticated;
grant execute on function public.global_brand_lookup(text) to anon,authenticated;
create function public.global_brand_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M25','brand.manage') or global_private.allowed(target,'M25','brand.verify')
$$;
revoke all on function public.global_brand_access(uuid) from public,anon,authenticated;
grant execute on function public.global_brand_access(uuid) to authenticated;
commit;
