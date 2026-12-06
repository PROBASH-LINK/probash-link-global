begin;
create table global_private.ticket_service_requests (
 id uuid primary key, segment uuid not null references global_private.ticket_segments, requester uuid not null references auth.users,
 kind text not null check(kind in ('change','cancel')), reason text not null check(length(reason) between 4 and 400),
 state text not null default 'requested' check(state in ('requested','quoted','accepted','declined','withdrawn','confirmed')),
 opened_at timestamptz not null default now(), quoted_by uuid references auth.users, terms text, expires timestamptz,
 flight text, origin text, destination text, departs timestamptz, arrives timestamptz,
 consent text, decided_at timestamptz, confirmed_by uuid references auth.users, confirmed_at timestamptz, supplier_ref text,
 replacement uuid unique references global_private.ticket_segments
);
create unique index ticket_active_service on global_private.ticket_service_requests(segment) where state not in ('declined','withdrawn');
create table global_private.ticket_service_costs (
 request_id uuid not null references global_private.ticket_service_requests, kind text not null check(kind in ('fee','refund')),
 policy_id uuid not null references public.finance_policies, version text not null, currency text not null,
 amount numeric(16,2) not null check(amount>0 and amount::text<>'NaN'), primary key(request_id,kind)
);
create table global_private.ticket_service_receipts (
 entry_id uuid primary key references public.finance_entries, org_id uuid not null references public.organizations, external_ref text not null, request_id uuid not null,kind text not null,
 foreign key(request_id,kind) references global_private.ticket_service_costs
);
create unique index ticket_service_receipt_once on global_private.ticket_service_receipts(org_id,lower(external_ref));
alter table global_private.ticket_service_requests enable row level security;
alter table global_private.ticket_service_costs enable row level security;
alter table global_private.ticket_service_receipts enable row level security;
revoke all on global_private.ticket_service_requests,global_private.ticket_service_costs,global_private.ticket_service_receipts from public,anon,authenticated;

create function public.global_ticket_service_open(item uuid,leg uuid,attempt uuid,operation text,detail text)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; prior global_private.ticket_service_requests;
begin
 if not global_private.verified() then raise insufficient_privilege; end if;
 select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id join global_private.ticket_segments t on t.order_id=s.id
 where s.id=item and r.requester_id=auth.uid() and t.id=leg and s.status in ('accepted','delivered','completed','disputed') for update of s;
 if not found then raise insufficient_privilege; end if;
 select * into prior from global_private.ticket_service_requests where id=attempt;
 if found then
   if (prior.segment,prior.requester,prior.kind,prior.reason) is not distinct from (leg,auth.uid(),operation,trim(detail)) then return; end if;
   raise insufficient_privilege;
 end if;
 insert into global_private.ticket_service_requests(id,segment,requester,kind,reason) values(attempt,leg,auth.uid(),operation,trim(detail));
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),o.org_id,'ticket.service_requested',attempt);
end $$;

create function public.global_ticket_service_quote(target uuid,service_id uuid,conditions text,until_at timestamptz,fee_policy uuid,refund_policy uuid,
 next_flight text,from_airport text,to_airport text,departure timestamptz,arrival timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare s global_private.ticket_service_requests; o public.service_orders; p public.finance_policies; k text; pid uuid;
begin
 if not global_private.allowed(target,'M23','order.fulfil') then raise insufficient_privilege; end if;
 select q.* into s from global_private.ticket_service_requests q join global_private.ticket_segments t on t.id=q.segment
 join public.service_orders a on a.id=t.order_id where q.id=service_id and a.org_id=target and q.requester<>auth.uid() for update of q;
 if not found or s.state<>'requested' then raise insufficient_privilege; end if;
 select a.* into strict o from public.service_orders a join global_private.ticket_segments t on t.order_id=a.id where t.id=s.segment;
 if conditions is null or length(trim(conditions)) not between 4 and 400 or until_at is null or not isfinite(until_at) or until_at<=clock_timestamp()
 or (fee_policy is not null and fee_policy=refund_policy) then raise check_violation; end if;
 if s.kind='change' then
   if next_flight is null or length(trim(next_flight)) not between 3 and 12 or from_airport is null or to_airport is null
     or from_airport !~ '^[A-Z]{3}$' or to_airport !~ '^[A-Z]{3}$' or from_airport=to_airport or departure is null or arrival is null
     or not isfinite(departure) or not isfinite(arrival) or departure<=clock_timestamp() or arrival<=departure then raise check_violation; end if;
 elsif num_nonnulls(next_flight,from_airport,to_airport,departure,arrival)>0 then raise check_violation; end if;
 foreach k in array array['fee','refund'] loop
   pid:=case when k='fee' then fee_policy else refund_policy end;
   if pid is not null then
     select * into p from public.finance_policies where org_id=target and id=pid and book='partner' and approved and currency=o.currency
       and effective_from<=now() and (effective_until is null or effective_until>=until_at) and amount>0 and amount::text<>'NaN' for share;
     if not found then raise insufficient_privilege; end if;
     insert into global_private.ticket_service_costs values(s.id,k,p.id,p.version,p.currency,p.amount);
   end if;
 end loop;
 update global_private.ticket_service_requests set state='quoted',terms=trim(conditions),expires=until_at,quoted_by=auth.uid(),
 flight=trim(next_flight),origin=from_airport,destination=to_airport,departs=departure,arrives=arrival where id=s.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'ticket.terms_quoted',s.id);
end $$;

create function public.global_ticket_service_decide(service_id uuid,choice text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare s global_private.ticket_service_requests; org uuid;
begin
 if not global_private.verified() or choice is null or choice not in ('accepted','declined','withdrawn') or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
 select * into s from global_private.ticket_service_requests where id=service_id and requester=auth.uid() for update;
 if not found then raise insufficient_privilege; end if;
 if s.state=choice and s.consent=trim(proof) then return; end if;
 if not ((choice='withdrawn' and s.state in ('requested','quoted')) or (s.state='quoted' and choice='declined') or
 (s.state='quoted' and choice='accepted' and s.expires>clock_timestamp() and s.quoted_by<>auth.uid())) then raise insufficient_privilege; end if;
 select o.org_id into org from global_private.ticket_segments t join public.service_orders o on o.id=t.order_id where t.id=s.segment;
 update global_private.ticket_service_requests set state=choice,consent=trim(proof),decided_at=now() where id=s.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),org,'ticket.terms_'||choice,s.id);
end $$;

create function public.global_ticket_supplier_result(target uuid,service_id uuid,proof text,new_booking text,new_ticket text)
returns void language plpgsql security definer set search_path='' as $$
declare s global_private.ticket_service_requests; t global_private.ticket_segments; r global_private.ticket_segments;
begin
 if not global_private.allowed(target,'M23','order.fulfil') or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
 perform 1 from public.service_orders o join global_private.ticket_segments locked_leg on locked_leg.order_id=o.id join global_private.ticket_service_requests q on q.segment=locked_leg.id where q.id=service_id and o.org_id=target and q.requester<>auth.uid() for update of o;
 select q.* into s from global_private.ticket_service_requests q join global_private.ticket_segments leg on leg.id=q.segment join public.service_orders o on o.id=leg.order_id
 where q.id=service_id and o.org_id=target and q.requester<>auth.uid() for update of q;
 if not found then raise insufficient_privilege; end if;
 if s.kind='cancel' and num_nonnulls(new_booking,new_ticket)>0 then raise check_violation; end if;
 if s.state='confirmed' then
   select * into r from global_private.ticket_segments where id=s.replacement;
   if (s.confirmed_by,s.supplier_ref,r.booking_ref,r.ticket_ref) is not distinct from (auth.uid(),trim(proof),upper(trim(new_booking)),trim(new_ticket)) then return; end if;
   raise insufficient_privilege;
 end if;
 if s.state<>'accepted' then raise insufficient_privilege; end if;
 select * into strict t from global_private.ticket_segments where id=s.segment;
 if s.kind='change' then
   insert into global_private.ticket_segments(id,order_id,recorded_by,traveler_ref,supplier,booking_ref,ticket_ref,flight,origin,destination,departs,arrives,evidence)
   values(gen_random_uuid(),t.order_id,auth.uid(),t.traveler_ref,t.supplier,upper(trim(new_booking)),trim(new_ticket),s.flight,s.origin,s.destination,s.departs,s.arrives,trim(proof)) returning * into r;
 end if;
 update global_private.ticket_service_requests set state='confirmed',confirmed_by=auth.uid(),confirmed_at=now(),supplier_ref=trim(proof),replacement=r.id where id=s.id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'ticket.supplier_confirmed',s.id);
end $$;

create function global_private.ticket_cost_state(service_id uuid,component text) returns text language sql stable security definer set search_path='' as $$
 select coalesce((select case when rev.id is not null then 'reversal_pending' when e.reconciled_at is not null then 'reconciled'
   when e.posted_at is not null then 'posted' else 'entered' end
 from global_private.ticket_service_receipts l join public.finance_entries e on e.id=l.entry_id
 left join public.finance_entries rev on rev.reversal_of=e.id
 where l.request_id=service_id and l.kind=component and rev.reconciled_at is null limit 1),'awaiting_receipt')
$$;
create function public.global_ticket_finance_enter(target uuid,service_id uuid,component text,attempt uuid,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare c global_private.ticket_service_costs; s global_private.ticket_service_requests; entry uuid; p public.finance_policies;
begin
 if not global_private.allowed(target,'M20','finance.enter') or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
 select q.* into s from global_private.ticket_service_requests q join global_private.ticket_segments t on t.id=q.segment join public.service_orders o on o.id=t.order_id
 where q.id=service_id and o.org_id=target and q.state='confirmed' and auth.uid() not in (q.requester,q.quoted_by,q.confirmed_by) for update of q;
 if not found then raise insufficient_privilege; end if;
 select * into c from global_private.ticket_service_costs where request_id=service_id and kind=component;
 if not found then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||attempt::text,20));
 select id into entry from public.finance_entries where org_id=target and retry_key=attempt;
 if found then
   if exists(select from global_private.ticket_service_receipts l join public.finance_entries e on e.id=l.entry_id where l.entry_id=entry and l.request_id=service_id
     and l.kind=component and e.reference=trim(proof) and e.maker=auth.uid()) then return; end if;
   raise insufficient_privilege;
 end if;
 if global_private.ticket_cost_state(service_id,component)<>'awaiting_receipt' then raise insufficient_privilege; end if;
 select * into p from public.finance_policies where id=c.policy_id and org_id=target and book='partner' and version=c.version and currency=c.currency and amount=c.amount and approved for share;
 if not found then raise insufficient_privilege; end if;
 if component='refund' then
   insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
   values(target,c.policy_id,c.version,'partner',c.currency,-c.amount,trim(proof),attempt,auth.uid()) returning id into entry;
   insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.entered',entry);
 else
   entry:=public.global_finance_enter(target,c.policy_id,null,proof,attempt);
 end if;
 insert into global_private.ticket_service_receipts (entry_id,org_id,external_ref,request_id,kind) values(entry,target,trim(proof),service_id,component);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'ticket.'||component||'_entered',service_id);
end $$;
create or replace function public.global_finance_confirm(target uuid, item uuid, operation text) returns void language plpgsql security definer set search_path='' as $$
begin
 if operation='post' and global_private.allowed(target,'M20','finance.approve') then
 update public.finance_entries e set checker=auth.uid(),posted_at=now() where e.id=item and e.org_id=target and e.maker<>auth.uid() and e.checker is null
 and (e.reversal_of is not null or exists(select 1 from public.finance_policies p where p.id=e.policy_id and p.approved and p.version=e.policy_version and p.currency=e.currency and p.book=e.book and (p.amount=e.amount or (e.amount=-p.amount and exists(select from global_private.ticket_service_receipts l where l.entry_id=e.id and l.kind='refund' and l.org_id=e.org_id))) and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())));
 elsif operation='reconcile' and global_private.allowed(target,'M20','finance.reconcile') then
 update public.finance_entries set reconciler=auth.uid(),reconciled_at=now() where id=item and org_id=target and checker is not null and reconciler is null and auth.uid() not in (maker,checker);
 else raise insufficient_privilege; end if;
 if not found then raise insufficient_privilege; end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.'||operation,item);
end $$;
create or replace function global_private.record_posted_journal() returns trigger language plpgsql security definer set search_path='' as $$
declare m global_private.journal_mappings; original global_private.posted_journals;
begin
  if new.reversal_of is not null then
    select * into original from global_private.posted_journals where entry_id=new.reversal_of and org_id=new.org_id;
    if not found then return new; end if;
    if new.currency<>original.currency or new.amount<>(select -e.amount from public.finance_entries e where e.id=new.reversal_of and e.org_id=new.org_id) or new.book<>original.book then raise check_violation; end if;
    insert into global_private.posted_journals values(new.id,new.org_id,original.mapping_id,original.credit,original.debit,original.amount,original.currency,original.book,new.posted_at);
  else
    select * into m from global_private.journal_mappings where org_id=new.org_id and policy_id=new.policy_id and policy_version=new.policy_version and decision='approved' for share;
    if not found then return new; end if;
    insert into global_private.posted_journals values(new.id,new.org_id,m.id,m.debit,m.credit,abs(new.amount),new.currency,new.book,new.posted_at);
  end if;
  return new;
end $$;
create function public.global_ticket_service_desk(target uuid,item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.service_orders; owner uuid; provider boolean; finance boolean; mine boolean;
begin
 select s.* into o from public.service_orders s join public.service_offers f on f.id=s.offer_id where s.id=item and f.category in ('travel','ticketing');
 select requester_id into owner from public.service_requests where id=o.request_id;
 mine:=target is null and owner=auth.uid();
 provider:=coalesce(o.org_id=target and global_private.allowed(target,'M23','order.fulfil') and owner<>auth.uid(),false);
 finance:=coalesce(o.org_id=target and public.global_finance_access(target),false);
 if o.id is null or not global_private.verified() or not coalesce(mine or provider or finance,false) then raise insufficient_privilege; end if;
 return jsonb_build_object('owner',mine,'provider',provider,'finance',finance and global_private.allowed(target,'M20','finance.enter'),
 'currency',o.currency,'policies',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'version',p.version,'amount',p.amount::text) order by p.label,p.version)
 from public.finance_policies p where provider and p.org_id=target and p.approved and p.book='partner' and p.currency=o.currency and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())),'[]'),
 'segments',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'flight',t.flight,'origin',t.origin,'destination',t.destination,'departs',t.departs,'arrives',t.arrives,
 'ticket',case when mine or provider then t.ticket_ref end,'status',coalesce((select case when q.kind='change' then 'reissued' else 'cancelled' end from global_private.ticket_service_requests q where q.segment=t.id and q.state='confirmed'),'issued'),
 'canRequest',mine and not exists(select from global_private.ticket_service_requests q where q.segment=t.id and q.state not in ('declined','withdrawn'))) order by t.departs,t.id)
 from global_private.ticket_segments t where t.order_id=item),'[]'),
 'requests',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'segment',t.id,'kind',q.kind,'state',q.state,'reason',q.reason,'terms',q.terms,'expires',q.expires,'live',q.expires>now(),
 'consent',q.consent,'supplier',q.supplier_ref,'replacement',q.replacement,'flight',q.flight,'origin',q.origin,'destination',q.destination,'departs',q.departs,'arrives',q.arrives,
 'canEnter',finance and global_private.allowed(target,'M20','finance.enter') and auth.uid() not in(q.requester,q.quoted_by,q.confirmed_by),
 'settled',q.state='confirmed' and not exists(select from global_private.ticket_service_costs c where c.request_id=q.id and global_private.ticket_cost_state(q.id,c.kind)<>'reconciled'),
 'costs',coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'amount',c.amount::text,'currency',c.currency,'version',c.version,'state',global_private.ticket_cost_state(q.id,c.kind)) order by c.kind)
 from global_private.ticket_service_costs c where c.request_id=q.id),'[]')) order by q.opened_at,q.id)
 from global_private.ticket_service_requests q join global_private.ticket_segments t on t.id=q.segment where t.order_id=item),'[]'));
end $$;
create function public.global_ticket_finance_queue(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(distinct o.id),'[]') from public.service_orders o join global_private.ticket_segments t on t.order_id=o.id join global_private.ticket_service_requests q on q.segment=t.id
 join global_private.ticket_service_costs c on c.request_id=q.id where o.org_id=target and public.global_finance_access(target) and q.state='confirmed' and global_private.ticket_cost_state(q.id,c.kind)<>'reconciled'
$$;
create or replace function public.global_ticket_itineraries(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('order',s.id,'required',s.ticket_evidence_required,'segments',coalesce((
    select jsonb_agg(jsonb_build_object('id',t.id,'traveler',t.traveler_ref,'supplier',t.supplier,'booking',t.booking_ref,'ticket',t.ticket_ref,'flight',t.flight,
      'state',coalesce((select case when q.kind='change' then 'reissued' else 'cancelled' end from global_private.ticket_service_requests q where q.segment=t.id and q.state='confirmed'),'issued'),'origin',t.origin,'destination',t.destination,'departs',t.departs,'arrives',t.arrives) order by t.departs,t.traveler_ref,t.id)
    from global_private.ticket_segments t where t.order_id=s.id),'[]')) order by s.id),'[]')
  from public.service_orders s join public.service_offers f on f.id=s.offer_id join public.service_requests r on r.id=s.request_id
  where f.category in ('travel','ticketing') and global_private.verified() and ((target is null and r.requester_id=auth.uid()) or (target=s.org_id and global_private.allowed(target,'M23','order.fulfil')))
$$;
create or replace function global_private.require_ticket_evidence() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from global_private.ticket_segments t where t.order_id=new.id and not exists(select from global_private.ticket_service_requests q where q.segment=t.id and q.state='confirmed'))
 then raise exception 'A current issued segment is required for delivery' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function global_private.ticket_cost_state(uuid,text),public.global_ticket_service_open(uuid,uuid,uuid,text,text),public.global_ticket_service_quote(uuid,uuid,text,timestamptz,uuid,uuid,text,text,text,timestamptz,timestamptz),
 public.global_ticket_service_decide(uuid,text,text),public.global_ticket_supplier_result(uuid,uuid,text,text,text),public.global_ticket_finance_enter(uuid,uuid,text,uuid,text),public.global_ticket_service_desk(uuid,uuid),public.global_ticket_finance_queue(uuid) from public,anon,authenticated;
grant execute on function public.global_ticket_service_open(uuid,uuid,uuid,text,text),public.global_ticket_service_quote(uuid,uuid,text,timestamptz,uuid,uuid,text,text,text,timestamptz,timestamptz),
 public.global_ticket_service_decide(uuid,text,text),public.global_ticket_supplier_result(uuid,uuid,text,text,text),public.global_ticket_finance_enter(uuid,uuid,text,uuid,text),public.global_ticket_service_desk(uuid,uuid),public.global_ticket_finance_queue(uuid) to authenticated;
commit;
