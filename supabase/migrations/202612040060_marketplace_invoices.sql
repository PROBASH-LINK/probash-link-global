begin;
create table global_private.order_invoices (
  order_id uuid primary key references public.service_orders, org_id uuid not null references public.organizations,
  invoice_ref text not null check(length(invoice_ref) between 4 and 140), scope text not null, customer_total numeric(16,2) not null,
  currency text not null, service_agreement text not null, supplier_name text not null check(length(supplier_name) between 2 and 140),
  supplier_bill text not null check(length(supplier_bill) between 4 and 140), policy uuid not null, version text not null,
  supplier_due numeric(16,2) not null check(supplier_due>0), issuer uuid not null references auth.users, issued_at timestamptz not null default clock_timestamp(),
  foreign key(org_id,policy) references public.finance_policies(org_id,id)
);
create unique index marketplace_invoice_ref on global_private.order_invoices(org_id,lower(invoice_ref));
create unique index marketplace_supplier_bill on global_private.order_invoices(org_id,lower(supplier_name),lower(supplier_bill));
create table global_private.order_remittances (
  entry uuid primary key references public.finance_entries, order_id uuid not null references global_private.order_invoices,
  org_id uuid not null references public.organizations, receipt_ref text not null
);
create unique index marketplace_remittance_receipt on global_private.order_remittances(org_id,lower(receipt_ref));
alter table global_private.order_invoices enable row level security;
alter table global_private.order_remittances enable row level security;
revoke all on global_private.order_invoices,global_private.order_remittances from public,anon,authenticated;

create function public.global_order_invoice(target uuid,item uuid,invoice text,supplier text,bill text,chosen_policy uuid)
returns void language plpgsql security definer set search_path='' as $$
declare o public.service_orders; f public.service_offers; i global_private.order_invoices; p public.finance_policies;
begin
  select s.* into o from public.service_orders s join public.service_requests r on r.id=s.request_id
    where s.id=item and s.org_id=target and r.requester_id<>auth.uid() and s.status='completed' for update of s;
  if not found then raise insufficient_privilege; end if;
  select * into strict f from public.service_offers where id=o.offer_id;
  if not global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil') then raise insufficient_privilege; end if;
  select * into i from global_private.order_invoices where order_id=item;
  if found then
    if (i.issuer,i.invoice_ref,i.supplier_name,i.supplier_bill,i.policy) is distinct from
      (auth.uid(),trim(invoice),trim(supplier),trim(bill),chosen_policy) then raise unique_violation; end if;
    return;
  end if;
  select * into p from public.finance_policies where id=chosen_policy and org_id=target and approved and book='partner'
    and amount::text<>'NaN' and currency=o.currency and effective_from<=now() and (effective_until is null or effective_until>now()) for share;
  if not found then raise insufficient_privilege; end if;
  insert into global_private.order_invoices values(item,target,trim(invoice),o.scope_of_work,o.amount,o.currency,f.agreement_ref,
    trim(supplier),trim(bill),p.id,p.version,p.amount,auth.uid(),clock_timestamp());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'marketplace.invoice_issued',item);
end $$;

create function public.global_order_remit(target uuid,item uuid,attempt uuid,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare i global_private.order_invoices; prior public.finance_entries; saved uuid;
begin
  if not global_private.allowed(target,'M20','finance.enter') or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
  select x.* into i from global_private.order_invoices x join public.service_orders o on o.id=x.order_id
    join public.service_requests r on r.id=o.request_id where x.order_id=item and x.org_id=target and o.status='completed'
    and auth.uid() not in(x.issuer,r.requester_id) for update of x;
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||attempt::text,20));
  select * into prior from public.finance_entries where org_id=target and retry_key=attempt;
  if found then
    if prior.maker=auth.uid() and prior.reference=trim(proof) and exists(select from global_private.order_remittances where entry=prior.id and order_id=item)
      then return; end if;
    raise insufficient_privilege;
  end if;
  if exists(select from global_private.order_remittances l where l.order_id=item and not exists(select from public.finance_entries rev
    where rev.reversal_of=l.entry and rev.reconciled_at is not null)) then raise insufficient_privilege; end if;
  perform 1 from public.finance_policies where id=i.policy and org_id=target and approved and book='partner' and currency=i.currency and amount=i.supplier_due and version=i.version for share;
  if not found then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||lower(trim(proof)),60));
  if exists(select from public.finance_entries where org_id=target and book='partner' and lower(reference)=lower(trim(proof)))
    then raise unique_violation; end if;
  insert into public.finance_entries(org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
    values(target,i.policy,i.version,'partner',i.currency,i.supplier_due,trim(proof),attempt,auth.uid()) returning id into saved;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.entered',saved);
  insert into global_private.order_remittances values(saved,item,target,trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'marketplace.remittance_entered',item);
end $$;

create function public.global_finance_confirm_invoice(target uuid,item uuid,operation text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if operation is distinct from 'post' or not exists(select from global_private.order_remittances where org_id=target and entry=item) then
    perform public.global_finance_confirm(target,item,operation);
    return;
  end if;
  if not global_private.allowed(target,'M20','finance.approve') then raise insufficient_privilege; end if;
  update public.finance_entries e set checker=auth.uid(),posted_at=now()
    from global_private.order_remittances l join global_private.order_invoices i on i.order_id=l.order_id
      join public.finance_policies p on p.id=i.policy and p.org_id=i.org_id and p.approved
    where e.id=item and e.org_id=target and l.entry=e.id and e.maker<>auth.uid() and e.checker is null
      and (e.policy_id,e.policy_version,e.book,e.currency,e.amount)=(p.id,p.version,p.book,p.currency,p.amount)
      and (e.policy_version,e.book,e.currency,e.amount)=(i.version,'partner',i.currency,i.supplier_due);
  if not found then raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.post',item);
end $$;
revoke all on function public.global_finance_confirm_invoice(uuid,uuid,text) from public,anon;
grant execute on function public.global_finance_confirm_invoice(uuid,uuid,text) to authenticated;

create function global_private.marketplace_ledger_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' and new.book='partner' then
    perform pg_advisory_xact_lock(hashtextextended(new.org_id::text||lower(trim(new.reference)),60));
    if exists(select from global_private.order_remittances l where l.org_id=new.org_id and lower(l.receipt_ref)=lower(trim(new.reference)))
      then raise unique_violation; end if;
  elsif tg_op='UPDATE' and exists(select from global_private.order_remittances l join global_private.order_invoices i on i.order_id=l.order_id
    join public.service_orders o on o.id=i.order_id join public.service_requests r on r.id=o.request_id
    where l.entry=coalesce(new.reversal_of,new.id) and (new.checker in(i.issuer,r.requester_id) or new.reconciler in(i.issuer,r.requester_id))) then
    raise insufficient_privilege;
  end if;
  return new;
end $$;
create trigger marketplace_ledger_guard before insert or update of checker,reconciler on public.finance_entries
  for each row execute function global_private.marketplace_ledger_guard();
revoke all on function global_private.marketplace_ledger_guard() from public,anon,authenticated;

create function public.global_order_invoice_desk(target uuid,finance boolean) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.verified() or finance is null or (finance and (target is null or not public.global_finance_access(target))) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('order',o.id,'title',r.subject,'scope',coalesce(i.scope,o.scope_of_work),
    'currency',o.currency,'total',o.amount::text,'agreement',coalesce(i.service_agreement,f.agreement_ref),'invoice',i.invoice_ref,
    'issued',i.issued_at,'supplier',case when target is not null then i.supplier_name end,'bill',case when target is not null then i.supplier_bill end,
    'due',case when target is not null then i.supplier_due::text end,'version',case when target is not null then i.version end,
    'receipt',case when finance then ledger.reference end,'status',case when target is null then 'issued' when i.order_id is null then 'awaiting invoice' when ledger.id is null then 'awaiting remittance'
      when exists(select from public.finance_entries rev where rev.reversal_of=ledger.id) then 'reversal pending' when ledger.reconciled_at is not null then 'reconciled' when ledger.posted_at is not null then 'posted' else 'awaiting posting' end,
    'mayEnter',finance and i.order_id is not null and ledger.id is null and auth.uid() not in(i.issuer,r.requester_id) and global_private.allowed(target,'M20','finance.enter'),
    'policies',case when not finance and target is not null and i.order_id is null and auth.uid()<>r.requester_id then (select coalesce(jsonb_agg(
      jsonb_build_object('id',p.id,'label',p.label,'version',p.version,'due',p.amount::text) order by p.label,p.version),'[]') from public.finance_policies p
      where p.org_id=target and p.book='partner' and p.currency=o.currency and p.approved and p.amount::text<>'NaN'
        and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())) else '[]'::jsonb end)
    order by o.created_at desc),'[]') from public.service_orders o join public.service_offers f on f.id=o.offer_id
    join public.service_requests r on r.id=o.request_id left join global_private.order_invoices i on i.order_id=o.id
    left join lateral(select e.* from global_private.order_remittances l join public.finance_entries e on e.id=l.entry
      where l.order_id=o.id and not exists(select from public.finance_entries rev where rev.reversal_of=e.id and rev.reconciled_at is not null)
      order by e.entered_at desc limit 1) ledger on true
    where o.status='completed' and ((target is null and not finance and r.requester_id=auth.uid() and i.order_id is not null)
      or (o.org_id=target and ((finance and i.order_id is not null) or (not finance and global_private.allowed(target,global_private.offer_domain(f.category),'order.fulfil'))))));
end $$;
revoke all on function public.global_order_invoice(uuid,uuid,text,text,text,uuid),public.global_order_remit(uuid,uuid,uuid,text),
  public.global_order_invoice_desk(uuid,boolean) from public,anon,authenticated;
grant execute on function public.global_order_invoice(uuid,uuid,text,text,text,uuid),public.global_order_remit(uuid,uuid,uuid,text),
  public.global_order_invoice_desk(uuid,boolean) to authenticated;
commit;
