begin;
create table global_private.employee_terms (
 id uuid primary key, employment_id uuid not null references global_private.corporate_employees,
 org_id uuid not null, employee uuid not null, starts date not null, probation_due date not null,
 pay_cycle text not null check(pay_cycle in('week','month','hour')), base_rate numeric(16,2) not null check(base_rate>0 and base_rate<100000000000000),
 overtime_rate numeric(16,2) not null check(overtime_rate>=0 and overtime_rate<100000000000000), currency text not null check(currency~'^[A-Z]{3}$'),
 contract_ref text not null check(length(contract_ref) between 4 and 180), offer_snapshot text not null,
 preparer uuid not null references auth.users, response text check(response in('accepted','returned')), receipt text check(length(receipt) between 4 and 180),
 responded_at timestamptz, check(isfinite(starts) and isfinite(probation_due) and probation_due>=starts),check(preparer<>employee),
 foreign key(org_id,employee) references public.memberships
);
create unique index employee_terms_effective on global_private.employee_terms(org_id,employee,starts) where response is distinct from 'returned';
create unique index employee_initial_terms_once on global_private.employee_terms(employment_id) where response is distinct from 'returned';
create table global_private.probation_decisions (
 id uuid primary key, terms_id uuid not null references global_private.employee_terms, revision integer not null check(revision>0),decision text not null check(decision in('confirmed','extended','not_confirmed')),
 evidence text not null check(length(evidence) between 4 and 180), next_review date, reviewer uuid not null references auth.users,
 decided_at timestamptz not null default clock_timestamp(), unique(terms_id,revision),check((decision='extended')=(next_review is not null))
);
alter table global_private.employee_terms enable row level security;
alter table global_private.probation_decisions enable row level security;
revoke all on global_private.employee_terms,global_private.probation_decisions from public,anon,authenticated;
create view global_private.employment_terms_candidates as
 select e.id as employment_id,a.org_id,a.applicant_id as employee,h.offer_terms,op.title from global_private.corporate_employees e
 join public.applications a on a.id=e.application_id join global_private.career_hiring h on h.application_id=a.id and h.stage='onboarded'
 join public.opportunities op on (op.org_id,op.id)=(a.org_id,a.opportunity_id) and op.kind='careers'
 join public.memberships m on (m.org_id,m.person_id)=(a.org_id,a.applicant_id) and m.active
 where h.accepted_at is not null and h.offer_terms is not null and not exists(select from public.executive_assignments x where x.person_id=a.applicant_id and x.active);
revoke all on global_private.employment_terms_candidates from public,anon,authenticated;
create function public.global_terms_prepare(target uuid,employment uuid,attempt uuid,from_day date,due_day date,cycle text,base numeric,
 overtime numeric,denomination text,reference text) returns void language plpgsql security definer set search_path='' as $$
declare c global_private.employment_terms_candidates; t global_private.employee_terms;
begin
 if not global_private.allowed(target,'M21','terms.prepare') then raise insufficient_privilege; end if;
 select * into c from global_private.employment_terms_candidates where employment_id=employment and org_id=target and employee<>auth.uid();
 if not found then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||c.employee::text,71));
 select * into t from global_private.employee_terms where id=attempt;
 if found then
   if (t.employment_id,t.preparer,t.starts,t.probation_due,t.pay_cycle,t.base_rate,t.overtime_rate,t.currency,t.contract_ref) is not distinct from
   (employment,auth.uid(),from_day,due_day,cycle,base,overtime,denomination,trim(reference)) then return; end if; raise unique_violation;
 end if;
 if base<>round(base,2) or overtime<>round(overtime,2) or exists(select from global_private.employee_terms v where v.org_id=target and v.employee=c.employee and v.response='accepted' and v.starts>=from_day)
 then raise check_violation; end if;
 insert into global_private.employee_terms(id,employment_id,org_id,employee,starts,probation_due,pay_cycle,base_rate,overtime_rate,currency,contract_ref,offer_snapshot,preparer)
 values(attempt,employment,target,c.employee,from_day,due_day,cycle,base,overtime,denomination,trim(reference),c.offer_terms,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.terms_proposed',attempt);
end $$;
create function public.global_terms_respond(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare t global_private.employee_terms;
begin
 if not global_private.allowed(target,'M21','terms.self') then raise insufficient_privilege; end if;
 select * into t from global_private.employee_terms where id=item and employee=auth.uid() and org_id=target for update;
 if not found then raise insufficient_privilege; end if;
 if choice is null or choice not in('accepted','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if t.response is not null then
   if (t.response,t.receipt) is not distinct from(choice,trim(evidence)) then return; end if; raise check_violation;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||t.employee::text,71));
 if choice='accepted' and exists(select from global_private.employee_terms x where x.org_id=target and x.employee=t.employee and x.response='accepted' and x.starts>=t.starts)
 then raise check_violation; end if;
 update global_private.employee_terms set response=choice,receipt=trim(evidence),responded_at=clock_timestamp() where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.terms_'||choice,item);
end $$;
create function public.global_probation_decide(target uuid,item uuid,attempt uuid,expected integer,choice text,review_on date,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare t global_private.employee_terms; p global_private.probation_decisions; current_revision integer; due date;
begin
 if not global_private.allowed(target,'M21','probation.review') then raise insufficient_privilege; end if;
 select * into t from global_private.employee_terms where id=item and employee<>auth.uid() and preparer<>auth.uid() and org_id=target and response='accepted' for update;
 if not found then raise insufficient_privilege; end if;
 select * into p from global_private.probation_decisions where id=attempt;
 if found then
   if (p.terms_id,p.reviewer,p.decision,p.next_review,p.evidence,p.revision) is not distinct from(item,auth.uid(),choice,review_on,trim(evidence),expected+1)
   then return; end if; raise unique_violation;
 end if;
 select * into p from global_private.probation_decisions where terms_id=item order by revision desc limit 1;
 current_revision:=coalesce(p.revision,0);due:=coalesce(p.next_review,t.probation_due);
 if current_revision is distinct from expected or p.decision in('confirmed','not_confirmed') or current_date<due or
 (review_on is not null and (not isfinite(review_on) or review_on<=current_date)) then raise check_violation; end if;
 insert into global_private.probation_decisions values(attempt,item,current_revision+1,choice,trim(evidence),review_on,auth.uid(),clock_timestamp());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.probation_'||choice,attempt);
end $$;
create function public.global_employment_terms_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from unnest(array['terms.prepare','terms.self','probation.review','payroll.prepare']) p where global_private.allowed(target,'M21',p))
$$;
create function public.global_terms_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare prep boolean:=global_private.allowed(target,'M21','terms.prepare'); can_review boolean:=global_private.allowed(target,'M21','probation.review');
 payroll boolean:=global_private.allowed(target,'M21','payroll.prepare');
begin
 if not public.global_employment_terms_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('candidates',(select coalesce(jsonb_agg(jsonb_build_object('id',c.employment_id,'employee',c.employee,'title',c.title)
 order by c.title,c.employee),'[]') from global_private.employment_terms_candidates c where prep and c.org_id=target and c.employee<>auth.uid()
 and not exists(select from global_private.employee_terms x where x.employment_id=c.employment_id and x.response is distinct from 'returned')),
 'records',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'employee',t.employee,'starts',t.starts,'due',t.probation_due,'cycle',t.pay_cycle,'rate',t.base_rate::text,
 'overtime',t.overtime_rate::text,'currency',t.currency,'reference',t.contract_ref,'offer',case when not payroll or t.employee=auth.uid() or prep or can_review then t.offer_snapshot end,
 'response',t.response,'receipt',t.receipt,'respond',t.employee=auth.uid() and global_private.allowed(target,'M21','terms.self') and t.response is null,
 'review',can_review and auth.uid() not in(t.employee,t.preparer) and t.response='accepted' and coalesce(p.decision,'extended')='extended' and coalesce(p.next_review,t.probation_due)<=current_date,
 'version',coalesce(p.revision,0),'decisions',case when not payroll or t.employee=auth.uid() or prep or can_review then
 (select coalesce(jsonb_agg(jsonb_build_object('decision',d.decision,'proof',d.evidence,'next',d.next_review) order by d.revision),'[]')
 from global_private.probation_decisions d where d.terms_id=t.id) else '[]'::jsonb end) order by t.starts desc,t.id),'[]')
 from global_private.employee_terms t left join lateral(select x.* from global_private.probation_decisions x where x.terms_id=t.id order by x.revision desc limit 1) p on true
 where t.org_id=target and (prep or can_review or (payroll and t.response='accepted') or (t.employee=auth.uid() and global_private.allowed(target,'M21','terms.self')))));
end $$;
revoke all on function public.global_terms_prepare(uuid,uuid,uuid,date,date,text,numeric,numeric,text,text),public.global_terms_respond(uuid,uuid,text,text),
 public.global_probation_decide(uuid,uuid,uuid,integer,text,date,text),public.global_employment_terms_access(uuid),public.global_terms_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_terms_prepare(uuid,uuid,uuid,date,date,text,numeric,numeric,text,text),public.global_terms_respond(uuid,uuid,text,text),
 public.global_probation_decide(uuid,uuid,uuid,integer,text,date,text),public.global_employment_terms_access(uuid),public.global_terms_desk(uuid) to authenticated;
commit;
