begin;
create table global_private.pilgrimage_packages (
 id uuid primary key, offer_id uuid not null, operator uuid not null, revision text not null check(length(revision) between 1 and 60),
 title text not null check(length(title) between 3 and 140), departs date not null, returns_on date not null, licence text not null check(length(licence) between 4 and 140),
 licence_until date not null, verification_ref text not null check(length(verification_ref) between 4 and 180),
 eligibility text not null check(length(eligibility) between 10 and 1200), visa_required boolean not null, maker uuid not null references auth.users,
 examiner uuid references auth.users, decision text check(decision in('approved','returned')), receipt text check(length(receipt) between 4 and 180),
 decided_at timestamptz, revoked_at timestamptz, revoked_by uuid references auth.users, revocation_ref text,
 foreign key(operator,offer_id) references public.service_offers(org_id,id),unique(offer_id,revision),check(maker<>examiner),
 check(isfinite(departs) and isfinite(returns_on) and isfinite(licence_until) and departs<=returns_on and licence_until>=returns_on)
);
create table global_private.pilgrimage_bookings (
 order_id uuid primary key references public.service_orders, package_id uuid not null references global_private.pilgrimage_packages,
 customer uuid not null references auth.users, accepted_at timestamptz not null default clock_timestamp(),
 quoted_total numeric(16,2) not null, currency text not null, consent_ref text not null check(length(consent_ref) between 4 and 180)
);
alter table global_private.pilgrimage_packages enable row level security;
alter table global_private.pilgrimage_bookings enable row level security;
revoke all on global_private.pilgrimage_packages,global_private.pilgrimage_bookings from public,anon,authenticated;
create function public.global_pilgrimage_package_propose(target uuid,offer uuid,attempt uuid,version text,package_title text,start_day date,end_day date,
 licence_ref text,expires date,issuer_ref text,requirements text,visa boolean) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages;
begin
 if not global_private.allowed(target,'M24','order.fulfil') or not exists(select from public.service_offers f where f.org_id=target and f.id=offer and f.category='pilgrimage' and global_private.offer_live(f)) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,78));
 select * into p from global_private.pilgrimage_packages where id=attempt;
 if found then
  if(p.offer_id,p.operator,p.maker,p.revision,p.title,p.departs,p.returns_on,p.licence,p.licence_until,p.verification_ref,p.eligibility,p.visa_required) is not distinct from
   (offer,target,auth.uid(),trim(version),trim(package_title),start_day,end_day,trim(licence_ref),expires,trim(issuer_ref),trim(requirements),visa) then return; end if;raise unique_violation;
 end if;
 if start_day<current_date then raise check_violation; end if;
 insert into global_private.pilgrimage_packages(id,offer_id,operator,revision,title,departs,returns_on,licence,licence_until,verification_ref,eligibility,visa_required,maker)
 values(attempt,offer,target,trim(version),trim(package_title),start_day,end_day,trim(licence_ref),expires,trim(issuer_ref),trim(requirements),visa,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.package_proposed',attempt);
end $$;
create function public.global_pilgrimage_package_review(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages;
begin
 if not global_private.allowed(target,'M24','operator.verify') or (auth.jwt()->>'aal') is distinct from 'aal2' or evidence is null or length(trim(evidence)) not between 4 and 180 then raise insufficient_privilege; end if;
 select * into p from global_private.pilgrimage_packages where id=item and operator=target and maker<>auth.uid() for update;
 if not found then raise insufficient_privilege; end if;
 if choice='revoke' and p.decision='approved' then
   if p.revoked_at is not null then
     if (p.revoked_by,p.revocation_ref) is not distinct from(auth.uid(),trim(evidence)) then return; end if;raise check_violation;
   end if;
   update global_private.pilgrimage_packages set revoked_at=clock_timestamp(),revoked_by=auth.uid(),revocation_ref=trim(evidence) where id=item;
 elsif choice in('approved','returned') then
   if p.decision is not null then
     if (p.decision,p.examiner,p.receipt) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if;raise check_violation;
   end if;
   if choice='approved' and p.departs<current_date then raise check_violation; end if;
   update global_private.pilgrimage_packages set decision=choice,examiner=auth.uid(),receipt=trim(evidence),decided_at=clock_timestamp() where id=item;
 else raise check_violation;end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.package_'||choice,item);
end $$;
create function public.global_pilgrimage_accept(item uuid,edition uuid,price numeric,money text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; p global_private.pilgrimage_packages; b global_private.pilgrimage_bookings;
begin
 if not global_private.verified() then raise insufficient_privilege; end if;
 select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id join public.service_offers f on f.id=s.offer_id
 where s.id=item and r.requester_id=auth.uid() and f.category='pilgrimage' for update of s;
 if not found then raise insufficient_privilege; end if;
 select * into b from global_private.pilgrimage_bookings where order_id=item;
 if found then
   if(b.package_id,b.customer,b.quoted_total,b.currency,b.consent_ref) is not distinct from(edition,auth.uid(),price,money,trim(evidence)) then return; end if;raise check_violation;
 end if;
 select * into p from global_private.pilgrimage_packages where id=edition and operator=o.org_id and offer_id=o.offer_id and decision='approved' and revoked_at is null
 and licence_until>=returns_on and departs>=current_date for share;
 if not found or o.status not in('quoted','accepted','delivered') or (o.amount,o.currency) is distinct from(price,money) then raise check_violation; end if;
 insert into global_private.pilgrimage_bookings(order_id,package_id,customer,quoted_total,currency,consent_ref) values(item,edition,auth.uid(),price,money,trim(evidence));
 if o.status='quoted' then perform public.global_order_step(item,'accepted',null); end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'pilgrimage.package_accepted',item);
end $$;
create function global_private.pilgrimage_order_accept_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status='quoted' and new.status='accepted' and exists(select from public.service_offers f where f.id=new.offer_id and f.category='pilgrimage')
 and not exists(select from global_private.pilgrimage_bookings b join global_private.pilgrimage_packages p on p.id=b.package_id where b.order_id=new.id
 and p.operator=new.org_id and p.offer_id=new.offer_id and p.decision='approved' and p.revoked_at is null and p.departs>=current_date and (b.quoted_total,b.currency)=(new.amount,new.currency))
 then raise check_violation;end if;return new;
end $$;
create trigger pilgrimage_order_accept_guard before update of status on public.service_orders for each row execute function global_private.pilgrimage_order_accept_guard();
revoke all on function global_private.pilgrimage_order_accept_guard() from public,anon,authenticated;
create function public.global_pilgrimage_package_desk(target uuid,item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.service_orders; owner_id uuid; b global_private.pilgrimage_bookings; provider boolean; checker boolean;
begin
 select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id and f.category='pilgrimage' where s.id=item;
 select requester_id into owner_id from public.service_requests where id=o.request_id;
 provider:=coalesce(target=o.org_id and global_private.allowed(target,'M24','order.fulfil'),false);
 checker:=coalesce(target=o.org_id and global_private.allowed(target,'M24','operator.verify'),false);
 if o.id is null or not global_private.verified() or not ((target is null and owner_id=auth.uid()) or provider or checker) then raise insufficient_privilege; end if;
 select * into b from global_private.pilgrimage_bookings where order_id=item;
 return jsonb_build_object('offer',o.offer_id,'provide',provider,'status',o.status,'price',o.amount::text,'currency',o.currency,'consent',b.consent_ref,
 'packages',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'revision',p.revision,'departs',p.departs,'returns',p.returns_on,'licence',p.licence,'until',p.licence_until,
 'evidence',case when provider or checker then p.verification_ref end,'receipt',case when provider or checker then p.receipt end,'eligibility',p.eligibility,'visa',p.visa_required,
 'status',case when p.revoked_at is not null then 'revoked' else coalesce(p.decision,'under review') end,'selected',b.package_id is not distinct from p.id,
 'review',checker and p.maker<>auth.uid() and p.decision is null,'revoke',checker and p.maker<>auth.uid() and p.decision='approved' and p.revoked_at is null,
 'accept',target is null and b.order_id is null and o.status in('quoted','accepted','delivered') and p.decision='approved' and p.revoked_at is null and p.departs>=current_date)
 order by p.departs,p.revision),'[]') from global_private.pilgrimage_packages p where p.offer_id=o.offer_id and
 (provider or checker or p.id=b.package_id or (p.decision='approved' and p.revoked_at is null and p.departs>=current_date))));
end $$;
create function public.global_pilgrimage_review_queue(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title) order by x.title,x.id),'[]') from (
 select distinct on (f.id) o.id,f.title from public.service_offers f join public.service_orders o on o.offer_id=f.id and o.org_id=f.org_id
 where f.org_id=target and f.category='pilgrimage' and global_private.allowed(target,'M24','operator.verify') and exists(select from global_private.pilgrimage_packages p
 where p.offer_id=f.id and p.maker<>auth.uid() and p.revoked_at is null and p.decision is distinct from 'returned') order by f.id,o.created_at desc,o.id) x
$$;
revoke all on function public.global_pilgrimage_review_queue(uuid) from public,anon,authenticated;
grant execute on function public.global_pilgrimage_review_queue(uuid) to authenticated;
revoke all on function public.global_pilgrimage_package_propose(uuid,uuid,uuid,text,text,date,date,text,date,text,text,boolean),public.global_pilgrimage_package_review(uuid,uuid,text,text),
 public.global_pilgrimage_accept(uuid,uuid,numeric,text,text),public.global_pilgrimage_package_desk(uuid,uuid) from public,anon,authenticated;
grant execute on function public.global_pilgrimage_package_propose(uuid,uuid,uuid,text,text,date,date,text,date,text,text,boolean),public.global_pilgrimage_package_review(uuid,uuid,text,text),
 public.global_pilgrimage_accept(uuid,uuid,numeric,text,text),public.global_pilgrimage_package_desk(uuid,uuid) to authenticated;
commit;
