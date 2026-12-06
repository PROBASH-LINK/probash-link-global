begin;
create table global_private.payroll_statements (
 id uuid primary key, terms_id uuid not null references global_private.employee_terms, org_id uuid not null,
 employee uuid not null, start_day date not null, end_day date not null, currency text not null, basis jsonb not null,
 gross numeric(16,2) not null check(gross>=0), maker uuid not null references auth.users, reference text not null check(length(reference) between 4 and 180),
 decision text check(decision in('approved','returned')), checker uuid references auth.users, proof text check(length(proof) between 4 and 180),
 created_at timestamptz not null default clock_timestamp(), reviewed_at timestamptz, foreign key(org_id,employee) references public.memberships,
 check(isfinite(start_day) and isfinite(end_day) and start_day<=end_day),check(maker<>employee and checker<>employee and checker<>maker)
);
create index payroll_periods on global_private.payroll_statements(org_id,employee,start_day,end_day);
alter table global_private.payroll_statements enable row level security;
revoke all on global_private.payroll_statements from public,anon,authenticated;
create function global_private.payroll_basis(t global_private.employee_terms,from_day date,to_day date)
returns jsonb language plpgsql stable set search_path='' as $$
declare bounds tstzrange; paid_seconds numeric; extra_seconds numeric; history jsonb; base_amount numeric; ot_amount numeric;
begin
 if t.response is distinct from 'accepted' or from_day is null or to_day is null or not isfinite(from_day) or not isfinite(to_day)
 or from_day<t.starts or to_day<from_day or to_day>=(now() at time zone 'UTC')::date or to_day-from_day>366 then raise check_violation; end if;
 if t.pay_cycle='week' and to_day<>from_day+6 or t.pay_cycle='month' and to_day<>(from_day+interval '1 month')::date-1 then raise check_violation; end if;
 bounds:=tstzrange(from_day::timestamp at time zone 'UTC',(to_day+1)::timestamp at time zone 'UTC','[)');
 if exists(select from global_private.effective_timesheets h where h.org_id=t.org_id and h.employee=t.employee and tstzrange(h.starts,h.ends,'[)') && bounds
 and (h.ends is null or exists(select from global_private.effective_timesheets other where other.org_id=t.org_id and other.employee=t.employee and other.id<>h.id
 and tstzrange(other.starts,other.ends,'[)') && (tstzrange(h.starts,h.ends,'[)') * bounds))))
 or exists(select from global_private.timesheet_corrections c join global_private.attendance_intervals a on a.id=c.interval_id
 where a.org_id=t.org_id and a.employee=t.employee and c.decision is null and (tstzrange(c.prior_start,c.prior_end,'[)') && bounds or tstzrange(c.corrected_start,c.corrected_end,'[)') && bounds))
 or exists(select from global_private.shift_requests r join global_private.employee_shifts s on s.id=r.shift_id
 where s.org_id=t.org_id and r.employee=t.employee and r.kind='overtime' and r.decision is null and r.worked && bounds)
 or exists(select from global_private.shift_requests old join global_private.employee_shifts s on s.id=old.shift_id
 join global_private.effective_timesheets h on h.id=old.attendance_id where s.org_id=t.org_id and old.employee=t.employee and old.decision='approved'
 and tstzrange(h.starts,h.ends,'[)') && bounds and not isempty(global_private.overtime_basis(s,h)) and not exists(
 select from global_private.shift_requests current_claim join global_private.employee_shifts assigned on assigned.id=current_claim.shift_id
 where current_claim.attendance_id=h.id and current_claim.decision in('approved','declined') and current_claim.worked=tstzrange(h.starts,h.ends,'[)')
 and current_claim.extra=global_private.overtime_basis(assigned,h)))
 then raise check_violation; end if;
 with clipped as (
  select h.id,tstzrange(h.starts,h.ends,'[)') * bounds as work,r.extra * tstzmultirange(bounds) as additional,r.id as approval_id
  from global_private.effective_timesheets h left join global_private.authorized_overtime a on a.attendance_id=h.id
  left join global_private.shift_requests r on r.id=a.id
  where h.org_id=t.org_id and h.employee=t.employee and tstzrange(h.starts,h.ends,'[)') && bounds
 )
 select coalesce(sum(extract(epoch from upper(work)-lower(work))),0),
 coalesce(sum((select sum(extract(epoch from upper(p)-lower(p))) from unnest(additional) p)),0),
 coalesce(jsonb_agg(jsonb_build_object('attendance',id,'worked',work::text,'authorization',approval_id,'extra',additional::text) order by id),'[]')
 into paid_seconds,extra_seconds,history from clipped;
 base_amount:=case when t.pay_cycle='hour' then round((paid_seconds-extra_seconds)*t.base_rate/3600,2) else t.base_rate end;
 ot_amount:=round(extra_seconds*t.overtime_rate/3600,2);
 return jsonb_build_object('workSeconds',paid_seconds,'overtimeSeconds',extra_seconds,'basePay',base_amount,'overtimePay',ot_amount,'gross',base_amount+ot_amount,'history',history);
end $$;
revoke all on function global_private.payroll_basis(global_private.employee_terms,date,date) from public,anon,authenticated;
create function public.global_payroll_prepare(target uuid,terms uuid,attempt uuid,from_day date,to_day date,evidence text)
returns void language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare t global_private.employee_terms; p global_private.payroll_statements; b jsonb;
begin
 if not global_private.allowed(target,'M21','payroll.prepare') then raise insufficient_privilege; end if;
 select * into t from global_private.employee_terms where id=terms and org_id=target and employee<>auth.uid() and response='accepted';
 if not found then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||t.employee::text,41));
 select * into p from global_private.payroll_statements where id=attempt;
 if found then
   if (p.terms_id,p.start_day,p.end_day,p.maker,p.reference) is not distinct from (terms,from_day,to_day,auth.uid(),trim(evidence)) then return; end if;
   raise unique_violation;
 end if;
 b:=global_private.payroll_basis(t,from_day,to_day);
 if exists(select from global_private.payroll_statements x where x.org_id=target and x.employee=t.employee and x.decision is distinct from 'returned'
 and x.start_day<=to_day and x.end_day>=from_day) or exists(select from global_private.employee_terms x where x.org_id=target and x.employee=t.employee
 and x.response='accepted' and x.starts>t.starts and x.starts<=to_day) then raise check_violation; end if;
 insert into global_private.payroll_statements(id,terms_id,org_id,employee,start_day,end_day,currency,basis,gross,maker,reference)
 values(attempt,terms,target,t.employee,from_day,to_day,t.currency,b,(b->>'gross')::numeric,auth.uid(),trim(evidence));
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'payroll.prepared',attempt);
end $$;
create function public.global_payroll_decide(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare p global_private.payroll_statements; t global_private.employee_terms;
begin
 if not global_private.allowed(target,'M21','payroll.approve') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into p from global_private.payroll_statements where id=item and org_id=target and auth.uid() not in (maker,employee) for update;
 if not found then raise insufficient_privilege; end if;
 if choice is null or choice not in('approved','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if p.decision is not null then
   if (p.decision,p.checker,p.proof) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if; raise check_violation;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||p.employee::text,41));
 if choice='approved' then
   select * into strict t from global_private.employee_terms where id=p.terms_id;
   if p.basis is distinct from global_private.payroll_basis(t,p.start_day,p.end_day) or exists(select from global_private.employee_terms x where x.org_id=target and x.employee=t.employee and x.response='accepted' and x.starts>t.starts and x.starts<=p.end_day)
   then raise check_violation; end if;
 end if;
 update global_private.payroll_statements set checker=auth.uid(),decision=choice,proof=trim(evidence),reviewed_at=clock_timestamp() where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'payroll.'||choice,item);
end $$;
create function public.global_payroll_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M21','payroll.prepare') or global_private.allowed(target,'M21','payroll.approve') or global_private.allowed(target,'M21','terms.self')
$$;
create function public.global_payroll_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare prep boolean:=global_private.allowed(target,'M21','payroll.prepare'); can_review boolean:=global_private.allowed(target,'M21','payroll.approve');
begin
 if not public.global_payroll_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('terms',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'employee',t.employee,'reference',t.contract_ref,'cycle',t.pay_cycle,
 'rate',t.base_rate::text,'currency',t.currency) order by t.employee,t.starts),'[]') from global_private.employee_terms t where t.org_id=target and prep and t.employee<>auth.uid() and t.response='accepted'),
 'statements',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'employee',p.employee,'starts',p.start_day,'ends',p.end_day,'currency',p.currency,'base',p.basis->>'basePay',
 'overtime',p.basis->>'overtimePay','overtimeSeconds',p.basis->>'overtimeSeconds','gross',p.gross::text,'decision',p.decision,'reference',p.reference,'proof',p.proof,
 'review',can_review and auth.uid() not in(p.employee,p.maker) and p.decision is null) order by p.start_day desc,p.created_at desc),'[]')
 from global_private.payroll_statements p where p.org_id=target and (prep or can_review or (p.decision='approved' and p.employee=auth.uid() and global_private.allowed(target,'M21','terms.self')))));
end $$;
revoke all on function public.global_payroll_prepare(uuid,uuid,uuid,date,date,text),public.global_payroll_decide(uuid,uuid,text,text),public.global_payroll_access(uuid),
 public.global_payroll_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_payroll_prepare(uuid,uuid,uuid,date,date,text),public.global_payroll_decide(uuid,uuid,text,text),public.global_payroll_access(uuid),
 public.global_payroll_desk(uuid) to authenticated;
commit;
