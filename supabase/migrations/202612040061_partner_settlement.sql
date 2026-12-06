begin;
create table global_private.partner_service_matches (
  order_id uuid primary key references global_private.order_invoices, case_id uuid not null unique references public.processing_cases,
  agreement_id uuid not null references public.processing_agreements, payer uuid not null references public.organizations,
  payee uuid not null references public.organizations, mandate text not null, sender uuid not null references auth.users,
  case_receipt text not null, created_at timestamptz not null default clock_timestamp(), check(payer<>payee)
);
create table global_private.partner_payment_acceptances (
  entry_id uuid primary key references global_private.order_remittances, order_id uuid not null references global_private.partner_service_matches,
  signer uuid not null references auth.users, proof text not null check(length(proof) between 4 and 140), accepted_at timestamptz not null default clock_timestamp()
);
alter table global_private.partner_service_matches enable row level security;
alter table global_private.partner_payment_acceptances enable row level security;
revoke all on global_private.partner_service_matches,global_private.partner_payment_acceptances from public,anon,authenticated;

create view global_private.partner_match_options as
select c.id as case_id,a.id as agreement_id,a.source_org as payer,a.processing_org as payee,o.display_name as partner,
  r.agreement_ref as mandate,h.receipt as case_receipt,i.order_id,i.invoice_ref,i.supplier_bill,i.currency,i.supplier_due
from public.processing_cases c join public.processing_agreements a on a.id=c.agreement_id and a.approved
join global_private.processing_contract_reviews r on r.agreement_id=a.id and r.decision='approved'
join public.organizations o on o.id=a.processing_org and o.active
join public.custody_history h on h.case_id=c.id and h.to_status='returned' and h.actor=c.source_officer
join global_private.order_invoices i on i.org_id=a.source_org and i.service_agreement=r.agreement_ref and lower(i.supplier_name)=lower(o.display_name)
join public.service_orders so on so.id=i.order_id and so.status='completed'
where c.status='returned' and exists(select from public.custody_history received where received.case_id=c.id
  and received.to_status='received' and received.recorded_at>=a.valid_from and received.recorded_at<a.valid_until);
revoke all on global_private.partner_match_options from public,anon,authenticated;

create function public.global_partner_match(target uuid,item uuid,service_case uuid) returns void language plpgsql security definer set search_path='' as $$
declare existing global_private.partner_service_matches; candidate global_private.partner_match_options;
begin
  if not public.global_contract_signing_access(target) or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
  perform 1 from global_private.order_invoices where order_id=item and org_id=target for update;
  if not found then raise insufficient_privilege; end if;
  select * into existing from global_private.partner_service_matches where order_id=item;
  if found then
    if existing.case_id=service_case and existing.sender=auth.uid() then return; end if; raise insufficient_privilege;
  end if;
  select * into candidate from global_private.partner_match_options where order_id=item and case_id=service_case and payer=target;
  if not found then raise insufficient_privilege; end if;
  insert into global_private.partner_service_matches(order_id,case_id,agreement_id,payer,payee,mandate,sender,case_receipt)
    values(item,service_case,candidate.agreement_id,target,candidate.payee,candidate.mandate,auth.uid(),candidate.case_receipt);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'partner.service_matched',item);
end $$;
create function public.global_partner_payment_accept(target uuid,item uuid,payment uuid,proof text) returns void language plpgsql security definer set search_path='' as $$
declare m global_private.partner_service_matches; accepted global_private.partner_payment_acceptances;
begin
  if not public.global_contract_signing_access(target) or (auth.jwt()->>'aal') is distinct from 'aal2' or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
  select * into m from global_private.partner_service_matches where order_id=item and payee=target and sender<>auth.uid() for update;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.finance_entries e join global_private.order_remittances l on l.entry=e.id and l.order_id=item
    join global_private.order_invoices i on i.order_id=l.order_id
    where e.id=payment and e.org_id=m.payer and e.book='partner' and e.currency=i.currency and e.amount=i.supplier_due and e.reconciled_at is not null
    and e.reversal_of is null and auth.uid() not in (e.maker,e.checker,e.reconciler) and not exists(select from public.finance_entries rev where rev.reversal_of=e.id)
    for update of e;
  if not found then raise insufficient_privilege; end if;
  select * into accepted from global_private.partner_payment_acceptances where entry_id=payment;
  if found then
    if accepted.order_id=item and accepted.signer=auth.uid() and accepted.proof=trim(proof) then return; end if;
    raise insufficient_privilege;
  end if;
  insert into global_private.partner_payment_acceptances(entry_id,order_id,signer,proof) values(payment,item,auth.uid(),trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'partner.receipt_confirmed',item);
end $$;

create function public.global_partner_settlement_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.global_contract_signing_access(target) then raise insufficient_privilege; end if;
  return jsonb_build_object('options',(select coalesce(jsonb_agg(jsonb_build_object('order',o.order_id,'caseId',o.case_id,'mandate',o.mandate,
    'receipt',o.case_receipt,'invoice',o.invoice_ref,'bill',o.supplier_bill,'partner',o.partner,'due',o.supplier_due::text,'currency',o.currency)
    order by o.invoice_ref,o.case_id),'[]') from global_private.partner_match_options o where o.payer=target and not exists(select from global_private.partner_service_matches m
      where m.order_id=o.order_id or m.case_id=o.case_id)),
    'records',(select coalesce(jsonb_agg(jsonb_build_object('order',m.order_id,'mandate',m.mandate,'receipt',m.case_receipt,'invoice',i.invoice_ref,
      'bill',i.supplier_bill,'partner',peer.display_name,'due',i.supplier_due::text,'currency',i.currency,'payments',
      (select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'reference',e.reference,'proof',x.proof,'state',case when rev.reconciled_at is not null then 'reversed'
        when rev.id is not null then 'reversal pending' when x.entry_id is not null then 'confirmed by partner' when e.reconciled_at is not null then 'awaiting partner receipt'
        else 'awaiting reconciliation' end,'accept',target=m.payee and auth.uid()<>m.sender and e.reconciled_at is not null and auth.uid() not in(e.maker,e.checker,e.reconciler)
          and x.entry_id is null and rev.id is null) order by e.entered_at),'[]') from global_private.order_remittances l join public.finance_entries e on e.id=l.entry
        left join public.finance_entries rev on rev.reversal_of=e.id left join global_private.partner_payment_acceptances x on x.entry_id=e.id where l.order_id=m.order_id))
      order by m.created_at desc),'[]') from global_private.partner_service_matches m join global_private.order_invoices i on i.order_id=m.order_id
      join public.organizations peer on peer.id=case when target=m.payee then m.payer else m.payee end where target in(m.payer,m.payee)));
end $$;
revoke all on function public.global_partner_match(uuid,uuid,uuid),public.global_partner_payment_accept(uuid,uuid,uuid,text),
  public.global_partner_settlement_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_partner_match(uuid,uuid,uuid),public.global_partner_payment_accept(uuid,uuid,uuid,text),
  public.global_partner_settlement_desk(uuid) to authenticated;
commit;
