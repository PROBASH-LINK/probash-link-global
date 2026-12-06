begin;
alter table public.finance_policies drop constraint finance_policies_book_check, add constraint finance_policies_book_check check(book in('partner','recruitment','subscription','payroll','commission'));
alter table global_private.fee_policy_proposals drop constraint fee_policy_proposals_book_check, add constraint fee_policy_proposals_book_check check(book in('partner','recruitment','subscription','payroll','commission'));
create table global_private.commission_claims (
 id uuid primary key, order_id uuid not null references global_private.partner_service_matches,
 payer uuid not null, payee uuid not null references public.organizations, policy uuid not null, version text not null,
 currency text not null, amount numeric(16,2) not null check(amount>0), invoice_total numeric(16,2) not null, percentage numeric check(percentage>0 and percentage<=100),
 clause text not null check(length(clause) between 4 and 180), proposer uuid not null references auth.users, decision text check(decision in('accepted','returned')),
 signer uuid references auth.users, receipt text check(length(receipt) between 4 and 180),signed_at timestamptz,
 check(proposer<>signer and payer<>payee),foreign key(payer,policy) references public.finance_policies(org_id,id)
);
create unique index commission_per_service on global_private.commission_claims(order_id) where decision is distinct from 'returned';
create table global_private.commission_postings (
 entry uuid primary key, claim_id uuid not null references global_private.commission_claims, org_id uuid not null, attempt uuid not null,
 maker uuid not null references auth.users, reference text not null check(length(reference) between 4 and 140),unique(org_id,attempt),
 foreign key(org_id,entry) references public.finance_entries(org_id,id) deferrable initially deferred
);
create unique index commission_posting_ref on global_private.commission_postings(org_id,lower(reference));
alter table global_private.commission_claims enable row level security;
alter table global_private.commission_postings enable row level security;
revoke all on global_private.commission_claims,global_private.commission_postings from public,anon,authenticated;
create function public.global_commission_propose(target uuid,service uuid,attempt uuid,rate uuid,pct numeric,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare m global_private.partner_service_matches; i global_private.order_invoices; p public.finance_policies; c global_private.commission_claims;
begin
 if not public.global_contract_signing_access(target) or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into m from global_private.partner_service_matches where order_id=service and payer=target for update;
 if not found then raise insufficient_privilege; end if;
 select * into c from global_private.commission_claims where id=attempt;
 if found then
   if (c.order_id,c.proposer,c.policy,c.percentage,c.clause) is not distinct from(service,auth.uid(),rate,pct,trim(evidence)) then return; end if; raise unique_violation;
 end if;
 select * into strict i from global_private.order_invoices where order_id=service;
 select * into p from public.finance_policies where org_id=target and id=rate and book='commission' and currency=i.currency and approved
 and effective_from<=now() and (effective_until is null or effective_until>now()) for share;
 if not found or (pct is not null and (pct<=0 or pct>100 or p.amount<>round(i.customer_total*pct/100,2))) then raise check_violation; end if;
 insert into global_private.commission_claims(id,order_id,payer,payee,policy,version,currency,amount,invoice_total,percentage,clause,proposer)
 values(attempt,service,target,m.payee,p.id,p.version,p.currency,p.amount,i.customer_total,pct,trim(evidence),auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'commission.proposed',attempt);
end $$;
create function public.global_commission_accept(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare c global_private.commission_claims;
begin
 if not public.global_contract_signing_access(target) or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into c from global_private.commission_claims where id=item and payee=target and proposer<>auth.uid() for update;
 if not found then raise insufficient_privilege; end if;
 if choice is null or choice not in('accepted','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if c.decision is not null then
   if(c.decision,c.signer,c.receipt) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if; raise check_violation;
 end if;
 update global_private.commission_claims set decision=choice,signer=auth.uid(),receipt=trim(evidence),signed_at=clock_timestamp() where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'commission.'||choice,item);
end $$;
create function global_private.commission_journal_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare l global_private.commission_postings; c global_private.commission_claims;
begin
 if new.book<>'commission' then return new; end if;
 select * into l from global_private.commission_postings where org_id=new.org_id and entry=coalesce(new.reversal_of,new.id);
 if not found then raise insufficient_privilege; end if;
 select * into strict c from global_private.commission_claims where id=l.claim_id;
 if c.decision is distinct from 'accepted' or (c.policy,c.version,c.currency,c.amount) is distinct from(new.policy_id,new.policy_version,new.currency,abs(new.amount))
 or c.proposer in(new.maker,new.checker,new.reconciler) or c.signer in(new.maker,new.checker,new.reconciler) then raise insufficient_privilege; end if;
 if tg_op='INSERT' and new.reversal_of is null and (new.maker,new.reference,new.retry_key,new.amount) is distinct from(l.maker,l.reference,l.attempt,c.amount) then raise check_violation; end if;
 if new.reversal_of is null and (tg_op='INSERT' or new.posted_at is distinct from old.posted_at) and not exists(select from global_private.journal_mappings j where j.org_id=new.org_id and j.policy_id=c.policy and j.policy_version=c.version and j.decision='approved') then raise check_violation; end if;
 if tg_op='UPDATE' and new.reconciled_at is distinct from old.reconciled_at and not exists(select from global_private.posted_journals j where j.entry_id=new.id and j.org_id=new.org_id and j.book='commission' and j.currency=c.currency and j.amount=c.amount) then raise check_violation; end if;
 return new;
end $$;
create trigger commission_journal_guard before insert or update of checker,reconciler on public.finance_entries for each row execute function global_private.commission_journal_guard();
revoke all on function global_private.commission_journal_guard() from public,anon,authenticated;
create function public.global_commission_enter(target uuid,item uuid,attempt_id uuid,evidence text) returns uuid language plpgsql security definer set search_path='' as $$
declare c global_private.commission_claims; l global_private.commission_postings; entry_id uuid:=gen_random_uuid();
begin
 if not global_private.allowed(target,'M20','finance.enter') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into c from global_private.commission_claims where id=item and payer=target and decision='accepted' and auth.uid() not in(proposer,signer) for update;
 if not found then raise insufficient_privilege; end if;
 select * into l from global_private.commission_postings where org_id=target and attempt=attempt_id;
 if found then
   if(l.claim_id,l.maker,l.reference) is not distinct from(item,auth.uid(),trim(evidence)) then return l.entry; end if; raise unique_violation;
 end if;
 if exists(select from global_private.commission_postings x join public.finance_entries e on e.id=x.entry left join public.finance_entries rev on rev.reversal_of=e.id
 where x.claim_id=item and (e.reconciled_at is null or rev.reconciled_at is null)) then raise check_violation; end if;
 insert into global_private.commission_postings values(entry_id,item,target,attempt_id,auth.uid(),trim(evidence));
 insert into public.finance_entries(id,org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
 values(entry_id,target,c.policy,c.version,'commission',c.currency,c.amount,trim(evidence),attempt_id,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'commission.entered',entry_id);
 return entry_id;
end $$;
alter function public.global_finance_confirm_invoice(uuid,uuid,text) set schema global_private;
revoke all on function global_private.global_finance_confirm_invoice(uuid,uuid,text) from public,anon,authenticated;
create function public.global_finance_confirm_invoice(target uuid,item uuid,operation text) returns void language plpgsql security definer set search_path='' as $$
begin
 if operation='post' and exists(select from global_private.commission_postings where org_id=target and entry=item) then
   if not global_private.allowed(target,'M20','finance.approve') then raise insufficient_privilege; end if;
   update public.finance_entries set checker=auth.uid(),posted_at=clock_timestamp() where id=item and org_id=target and checker is null and maker<>auth.uid();
   if not found then raise insufficient_privilege; end if;
   insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'finance.post',item);
 else perform global_private.global_finance_confirm_invoice(target,item,operation); end if;
end $$;
create or replace function public.global_finance_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=global_private.global_finance_desk(target);
begin
 return jsonb_set(desk,'{policies}',(select coalesce(jsonb_agg(x.policy order by x.pos),'[]')
 from jsonb_array_elements(desk->'policies') with ordinality x(policy,pos) join public.finance_policies p on p.id=(x.policy->>'id')::uuid where p.book not in('payroll','commission')));
end $$;
create function public.global_commission_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare signing boolean:=public.global_contract_signing_access(target); finance boolean:=global_private.allowed(target,'M20','finance.enter');
begin
 if not(signing or finance) then raise insufficient_privilege; end if;
 return jsonb_build_object('services',(select coalesce(jsonb_agg(jsonb_build_object('id',m.order_id,'mandate',m.mandate,'invoice',i.invoice_ref,'total',i.customer_total::text,'currency',i.currency,
 'policies',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'version',p.version,'amount',p.amount::text) order by p.label),'[]') from public.finance_policies p where p.org_id=target and p.book='commission' and p.currency=i.currency and p.approved and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now()))) order by m.created_at),'[]') from global_private.partner_service_matches m join global_private.order_invoices i on i.order_id=m.order_id where signing and m.payer=target and not exists(select from global_private.commission_claims c where c.order_id=m.order_id and c.decision is distinct from 'returned')),
 'claims',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'contract',m.mandate,'invoice',i.invoice_ref,'partner',o.display_name,'clause',c.clause,'currency',c.currency,'amount',c.amount::text,'total',c.invoice_total::text,'percentage',c.percentage::text,'status',c.decision,'receipt',c.receipt,
 'accept',signing and c.payee=target and c.proposer<>auth.uid() and c.decision is null,'enter',finance and c.payer=target and c.decision='accepted' and auth.uid() not in(c.signer,c.proposer),
 'entries',(select coalesce(jsonb_agg(jsonb_build_object('reference',e.reference,'status',case when rev.reconciled_at is not null and e.reconciled_at is not null then 'reversed' when rev.id is not null then 'reversal pending' when e.reconciled_at is not null then 'reconciled' when e.posted_at is not null then 'posted' else 'awaiting posting' end) order by e.entered_at,e.id),'[]') from global_private.commission_postings x join public.finance_entries e on e.id=x.entry left join public.finance_entries rev on rev.reversal_of=e.id where x.claim_id=c.id)) order by c.order_id,c.id),'[]')
 from global_private.commission_claims c join global_private.partner_service_matches m on m.order_id=c.order_id join global_private.order_invoices i on i.order_id=c.order_id join public.organizations o on o.id=case when c.payer=target then c.payee else c.payer end
 where (signing and target in(c.payer,c.payee)) or (finance and c.payer=target and c.decision='accepted')));
end $$;
revoke all on function public.global_finance_confirm_invoice(uuid,uuid,text),public.global_commission_propose(uuid,uuid,uuid,uuid,numeric,text),public.global_commission_accept(uuid,uuid,text,text),
public.global_commission_enter(uuid,uuid,uuid,text),public.global_commission_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_finance_confirm_invoice(uuid,uuid,text),public.global_commission_propose(uuid,uuid,uuid,uuid,numeric,text),public.global_commission_accept(uuid,uuid,text,text),
public.global_commission_enter(uuid,uuid,uuid,text),public.global_commission_desk(uuid) to authenticated;
commit;
