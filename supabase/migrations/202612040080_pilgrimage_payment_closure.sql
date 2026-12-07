begin;
alter table public.finance_policies drop constraint finance_policies_book_check, add constraint finance_policies_book_check check(book in ('partner','recruitment','subscription','payroll','commission','pilgrimage'));
alter table global_private.fee_policy_proposals drop constraint fee_policy_proposals_book_check, add constraint fee_policy_proposals_book_check check(book in ('partner','recruitment','subscription','payroll','commission','pilgrimage'));

create table global_private.pilgrimage_receipts (
 entry uuid primary key, org_id uuid not null, order_id uuid not null references global_private.pilgrimage_bookings,
 attempt uuid not null, bank_ref text not null check(length(bank_ref) between 4 and 140), maker uuid not null references auth.users,
 unique(org_id,attempt), foreign key(org_id,entry) references public.finance_entries(org_id,id) deferrable initially deferred
);
create unique index pilgrimage_bank_receipt on global_private.pilgrimage_receipts(org_id,lower(bank_ref));
alter table global_private.pilgrimage_receipts enable row level security;
revoke all on global_private.pilgrimage_receipts from public,anon,authenticated;

create function global_private.pilgrim_receipt_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare receipt global_private.pilgrimage_receipts; booking global_private.pilgrimage_bookings;
begin
 select * into receipt from global_private.pilgrimage_receipts where entry=coalesce(new.reversal_of,new.id) and org_id=new.org_id;
 if not found or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 perform 1 from public.service_orders where id=receipt.order_id for update;
 select * into strict booking from global_private.pilgrimage_bookings where order_id=receipt.order_id;
 if booking.customer in(new.maker,new.checker,new.reconciler) then raise insufficient_privilege; end if;
 if (abs(new.amount),new.currency) is distinct from (booking.quoted_total,booking.currency) then raise check_violation; end if;
 if tg_op='INSERT' and new.reversal_of is null and (new.amount,new.maker,new.retry_key,new.reference) is distinct from
 (booking.quoted_total,receipt.maker,receipt.attempt,receipt.bank_ref) then raise check_violation; end if;
 if tg_op='UPDATE' and new.reconciled_at is distinct from old.reconciled_at and not exists(select from global_private.posted_journals j
 where j.entry_id=new.id and j.org_id=receipt.org_id and j.currency=new.currency and j.amount=abs(new.amount) and j.book='pilgrimage') then raise check_violation; end if;
 return new;
end $$;
create trigger pilgrim_receipt_guard before insert or update on public.finance_entries for each row when(new.book='pilgrimage') execute function global_private.pilgrim_receipt_guard();
revoke all on function global_private.pilgrim_receipt_guard() from public,anon,authenticated;

create function public.global_pilgrim_payment_enter(target uuid,item uuid,policy uuid,attempt uuid,proof text) returns uuid language plpgsql security definer set search_path='' as $$
declare b global_private.pilgrimage_bookings; p public.finance_policies; prior global_private.pilgrimage_receipts; id_new uuid:=gen_random_uuid();
begin
 if not global_private.allowed(target,'M20','finance.enter') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select booking.* into b from global_private.pilgrimage_bookings booking join public.service_orders o on o.id=booking.order_id
 where o.org_id=target and o.id=item and o.status in('accepted','delivered','completed') and booking.customer<>auth.uid() for update of o;
 if not found then raise insufficient_privilege; end if;
 select * into prior from global_private.pilgrimage_receipts r where r.org_id=target and r.attempt=global_pilgrim_payment_enter.attempt;
 if found then
  if (prior.order_id,prior.bank_ref,prior.maker) is not distinct from (item,trim(proof),auth.uid())
  and exists(select from public.finance_entries e where e.id=prior.entry and e.policy_id=policy) then return prior.entry; end if;
  raise unique_violation;
 end if;
 if exists(select from global_private.pilgrimage_receipts r join public.finance_entries e on e.id=r.entry left join public.finance_entries rev on rev.reversal_of=e.id
 where r.order_id=item and (e.reconciled_at is null or rev.reconciled_at is null)) then raise check_violation; end if;
 select x.* into p from public.finance_policies x join global_private.journal_mappings j on j.org_id=x.org_id and j.policy_id=x.id and j.policy_version=x.version
 where x.org_id=target and x.id=policy and x.book='pilgrimage' and x.approved and x.amount=b.quoted_total and x.currency=b.currency
 and x.effective_from<=now() and (x.effective_until is null or x.effective_until>now()) and j.decision='approved' for share of x,j;
 if not found then raise check_violation; end if;
 insert into global_private.pilgrimage_receipts values(id_new,target,item,attempt,trim(proof),auth.uid());
 insert into public.finance_entries(id,org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
 values(id_new,target,p.id,p.version,p.book,b.currency,b.quoted_total,trim(proof),attempt,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.payment_entered',item);
 return id_new;
end $$;

create function global_private.pilgrim_settled(item uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from global_private.pilgrimage_receipts r join public.finance_entries e on e.org_id=r.org_id and e.id=r.entry
 join global_private.posted_journals j on j.entry_id=e.id and j.org_id=e.org_id and j.amount=e.amount and j.currency=e.currency
 where r.order_id=item and e.reconciled_at is not null and not exists(select from public.finance_entries rev where rev.reversal_of=e.id))
$$;
create function global_private.pilgrim_close_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages;
begin
 if not exists(select from public.service_offers f where f.id=new.offer_id and f.category='pilgrimage') then return new; end if;
 select x.* into p from global_private.pilgrimage_packages x join global_private.pilgrimage_bookings b on b.package_id=x.id
 where b.order_id=new.id and x.operator=new.org_id and x.offer_id=new.offer_id and x.decision='approved' and x.revoked_at is null
 and x.licence_until>=x.returns_on and current_date>=x.returns_on and (b.quoted_total,b.currency)=(new.amount,new.currency) for share of x;
 if length(trim(coalesce(new.delivery_ref,''))) not between 4 and 240 or not found or not global_private.pilgrim_settled(new.id) then raise check_violation; end if;
 if not exists(select from global_private.pilgrims t where t.order_id=new.id and t.withdrawn_at is null)
 or exists(select from global_private.pilgrims t where t.order_id=new.id and t.withdrawn_at is null and
 (not exists(select from global_private.pilgrim_checks c where c.pilgrim=t.id and c.decision='cleared' and c.visa_until>=p.returns_on)
 or not exists(select from global_private.pilgrim_allocations a join global_private.pilgrim_groups g on g.id=a.group_id
 where a.pilgrim=t.id and g.package=p.id and g.decision='approved' and g.support_from<=p.departs and g.support_to>=p.returns_on))) then raise check_violation; end if;
 return new;
end $$;
create trigger pilgrim_close_guard before update of status on public.service_orders for each row
 when(old.status is distinct from new.status and new.status in('delivered','completed')) execute function global_private.pilgrim_close_guard();
revoke all on function global_private.pilgrim_close_guard(),global_private.pilgrim_settled(uuid) from public,anon,authenticated;

create function public.global_pilgrim_payment_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M20','finance.enter') then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',pk.title,'currency',b.currency,'amount',b.quoted_total::text,
 'settled',global_private.pilgrim_settled(o.id),'status',o.status,'policies',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'version',p.version) order by p.label),'[]')
 from public.finance_policies p join global_private.journal_mappings j on j.org_id=target and j.policy_id=p.id and j.policy_version=p.version and j.decision='approved'
 where p.org_id=target and p.book='pilgrimage' and p.approved and p.currency=b.currency and p.amount=b.quoted_total and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())),
 'open',not exists(select from global_private.pilgrimage_receipts r join public.finance_entries e on e.id=r.entry left join public.finance_entries rev on rev.reversal_of=e.id
 where r.order_id=o.id and (e.reconciled_at is null or rev.reconciled_at is null))) order by b.accepted_at desc),'[]')
 from global_private.pilgrimage_bookings b join public.service_orders o on o.id=b.order_id join global_private.pilgrimage_packages pk on pk.id=b.package_id
 where o.org_id=target and b.customer<>auth.uid() and o.status in('accepted','delivered','completed'));
end $$;
revoke all on function public.global_pilgrim_payment_enter(uuid,uuid,uuid,uuid,text),public.global_pilgrim_payment_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_pilgrim_payment_enter(uuid,uuid,uuid,uuid,text),public.global_pilgrim_payment_desk(uuid) to authenticated;
create or replace function public.global_finance_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=global_private.global_finance_desk(target);
begin
 return jsonb_set(desk,'{policies}',(select coalesce(jsonb_agg(x.policy order by x.pos),'[]')
 from jsonb_array_elements(desk->'policies') with ordinality x(policy,pos) join public.finance_policies p on p.id=(x.policy->>'id')::uuid
 where p.book not in('payroll','commission','pilgrimage')));
end $$;
commit;
