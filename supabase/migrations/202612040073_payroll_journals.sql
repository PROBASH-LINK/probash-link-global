begin;
alter table public.finance_policies drop constraint finance_policies_book_check, add constraint finance_policies_book_check check(book in('partner','recruitment','subscription','payroll'));
alter table global_private.fee_policy_proposals drop constraint fee_policy_proposals_book_check, add constraint fee_policy_proposals_book_check check(book in('partner','recruitment','subscription','payroll'));
create table global_private.payroll_postings (
 entry uuid primary key, statement_id uuid not null references global_private.payroll_statements, org_id uuid not null,
 attempt uuid not null, maker uuid not null references auth.users, reference text not null check(length(reference) between 4 and 140),
 policy_id uuid not null, unique(org_id,attempt), foreign key(org_id,entry) references public.finance_entries(org_id,id) deferrable initially deferred,
 foreign key(org_id,policy_id) references public.finance_policies(org_id,id)
);
create unique index payroll_posting_reference on global_private.payroll_postings(org_id,lower(reference));
alter table global_private.payroll_postings enable row level security;
revoke all on global_private.payroll_postings from public,anon,authenticated;
create function global_private.payroll_posting_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare l global_private.payroll_postings; p global_private.payroll_statements;
begin
 if new.book<>'payroll' then return new; end if;
 select * into l from global_private.payroll_postings where entry=coalesce(new.reversal_of,new.id) and org_id=new.org_id;
 if not found then raise insufficient_privilege; end if;
 select * into strict p from global_private.payroll_statements where id=l.statement_id;
 if p.decision is distinct from 'approved' or (new.policy_id,new.currency,abs(new.amount)) is distinct from (l.policy_id,p.currency,p.gross)
 or p.employee in(new.maker,new.checker,new.reconciler) then raise insufficient_privilege; end if;
 if tg_op='INSERT' and new.reversal_of is null and (new.maker,new.reference,new.retry_key,new.amount) is distinct from(l.maker,l.reference,l.attempt,p.gross)
 then raise check_violation; end if;
 if (tg_op='INSERT' or new.posted_at is distinct from old.posted_at) and new.reversal_of is null and not exists(select from global_private.journal_mappings j where j.org_id=new.org_id
 and j.policy_id=new.policy_id and j.policy_version=new.policy_version and j.decision='approved') then raise check_violation; end if;
 if tg_op='UPDATE' and new.reconciled_at is distinct from old.reconciled_at and not exists(select from global_private.posted_journals j where j.entry_id=new.id and j.org_id=new.org_id
 and j.book='payroll' and j.currency=p.currency and j.amount=p.gross) then raise check_violation; end if;
 return new;
end $$;
create trigger payroll_posting_guard before insert or update of checker,reconciler on public.finance_entries
 for each row execute function global_private.payroll_posting_guard();
revoke all on function global_private.payroll_posting_guard() from public,anon,authenticated;
create function public.global_payroll_posting_enter(target uuid,item uuid,policy uuid,attempt_id uuid,evidence text) returns uuid language plpgsql security definer set search_path='' as $$
declare t global_private.payroll_statements; p public.finance_policies; l global_private.payroll_postings; entry_id uuid:=gen_random_uuid();
begin
 if not global_private.allowed(target,'M20','finance.enter') or not global_private.allowed(target,'M21','payroll.post') or (auth.jwt()->>'aal') is distinct from 'aal2'
 then raise insufficient_privilege; end if;
 select * into t from global_private.payroll_statements where id=item and org_id=target and employee<>auth.uid() and decision='approved' and gross>0 for update;
 if not found then raise insufficient_privilege; end if;
 select * into l from global_private.payroll_postings where org_id=target and attempt=attempt_id;
 if found then
   if (l.statement_id,l.maker,l.policy_id,l.reference) is not distinct from(item,auth.uid(),policy,trim(evidence)) then return l.entry; end if;
   raise unique_violation;
 end if;
 if exists(select from global_private.payroll_postings x join public.finance_entries e on e.id=x.entry left join public.finance_entries rev on rev.reversal_of=e.id
 where x.statement_id=item and (e.reconciled_at is null or rev.reconciled_at is null)) then raise check_violation; end if;
 select * into p from public.finance_policies where id=policy and org_id=target and approved and book='payroll' and (amount,currency)=(t.gross,t.currency)
 and effective_from<=now() and (effective_until is null or effective_until>now()) for share;
 if not found then raise check_violation; end if;
 insert into global_private.payroll_postings values(entry_id,item,target,attempt_id,auth.uid(),trim(evidence),p.id);
 insert into public.finance_entries(id,org_id,policy_id,policy_version,book,currency,amount,reference,retry_key,maker)
 values(entry_id,target,p.id,p.version,p.book,p.currency,t.gross,trim(evidence),attempt_id,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'payroll.journal_entered',entry_id);
 return entry_id;
end $$;
create function public.global_payroll_posting_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not global_private.allowed(target,'M20','finance.enter') or not global_private.allowed(target,'M21','payroll.post') then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'starts',t.start_day,'ends',t.end_day,'reference',t.reference,'gross',t.gross::text,'currency',t.currency,
 'policies',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'label',p.label,'version',p.version) order by p.label),'[]') from public.finance_policies p
 join global_private.journal_mappings j on j.policy_id=p.id and j.policy_version=p.version and j.org_id=target and j.decision='approved'
 where p.org_id=target and p.book='payroll' and p.approved and p.currency=t.currency and p.amount=t.gross and p.effective_from<=now() and (p.effective_until is null or p.effective_until>now())),
 'entries',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'reference',e.reference,'status',case when rev.reconciled_at is not null and e.reconciled_at is not null then 'reversed'
 when rev.id is not null then 'reversal pending' when e.reconciled_at is not null then 'reconciled' when e.posted_at is not null then 'posted' else 'awaiting posting' end)
 order by e.entered_at,e.id),'[]') from global_private.payroll_postings x join public.finance_entries e on e.id=x.entry left join public.finance_entries rev on rev.reversal_of=e.id
 where x.statement_id=t.id)) order by t.start_day desc,t.id),'[]') from global_private.payroll_statements t where t.org_id=target and t.employee<>auth.uid() and t.decision='approved' and t.gross>0);
end $$;
alter function public.global_finance_desk(uuid) set schema global_private;
revoke all on function global_private.global_finance_desk(uuid) from public,anon,authenticated;
create function public.global_finance_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=global_private.global_finance_desk(target);
begin
 return jsonb_set(desk,'{policies}',(select coalesce(jsonb_agg(x.policy order by x.pos),'[]')
 from jsonb_array_elements(desk->'policies') with ordinality x(policy,pos) join public.finance_policies p on p.id=(x.policy->>'id')::uuid where p.book<>'payroll'));
end $$;
revoke all on function public.global_finance_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_finance_desk(uuid) to authenticated;
revoke all on function public.global_payroll_posting_enter(uuid,uuid,uuid,uuid,text),public.global_payroll_posting_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_payroll_posting_enter(uuid,uuid,uuid,uuid,text),public.global_payroll_posting_desk(uuid) to authenticated;
commit;
