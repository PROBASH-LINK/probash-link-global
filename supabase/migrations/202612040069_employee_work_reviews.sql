begin;
create table global_private.employee_work (
  id uuid primary key, org_id uuid not null, employee uuid not null, assigner uuid not null references auth.users,
  kind text not null check(kind in('task','measure')), title text not null check(length(title) between 3 and 140),
  starts date not null, due date not null, source text not null check(length(source) between 4 and 180),
  unit text, threshold numeric, direction text, check(due>=starts and isfinite(starts) and isfinite(due)),
  check(assigner<>employee), foreign key(org_id,employee) references public.memberships,
  check((kind='task' and unit is null and threshold is null and direction is null) or
    (kind='measure' and unit is not null and length(unit) between 1 and 48 and threshold is not null
    and threshold between -999999999999 and 999999999999 and direction is not null and direction in('minimum','maximum')))
);
create table global_private.employee_work_results (
  id uuid primary key, work_id uuid not null references global_private.employee_work, revision integer not null,
  actual numeric check(actual between -999999999999 and 999999999999), proof text not null check(length(proof) between 4 and 180),
  submitted_at timestamptz not null default clock_timestamp(), decision text check(decision in('accepted','returned')),
  reviewer uuid references auth.users, review_note text check(length(review_note) between 4 and 180), reviewed_at timestamptz,
  unique(work_id,revision)
);
create unique index employee_work_one_current on global_private.employee_work_results(work_id) where decision is distinct from 'returned';
alter table global_private.employee_work enable row level security;
alter table global_private.employee_work_results enable row level security;
revoke all on global_private.employee_work,global_private.employee_work_results from public,anon,authenticated;

create function public.global_work_assign(target uuid,attempt uuid,person uuid,category text,name text,from_day date,to_day date,
  reference text,metric_unit text,metric_target numeric,comparison text) returns void
language plpgsql security definer set search_path='' as $$
declare w global_private.employee_work;
begin
 if category is null or category not in('task','measure') or not global_private.allowed(target,'M21',category||'.assign')
   or auth.uid()=person or not exists(select from public.memberships m join auth.users u on u.id=m.person_id where m.org_id=target
   and m.person_id=person and m.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,69));
 select * into w from global_private.employee_work where id=attempt;
 if found then
   if (w.org_id,w.assigner,w.employee,w.kind,w.title,w.starts,w.due,w.source,w.unit,w.threshold,w.direction) is not distinct from
   (target,auth.uid(),person,category,trim(name),from_day,to_day,trim(reference),trim(metric_unit),metric_target,comparison) then return; end if; raise unique_violation;
 end if;
 insert into global_private.employee_work values(attempt,target,person,auth.uid(),category,trim(name),from_day,to_day,trim(reference),trim(metric_unit),metric_target,comparison);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||category||'_assigned',attempt);
end $$;
create function public.global_work_submit(target uuid,item uuid,attempt uuid,observed numeric,evidence text) returns void
language plpgsql security definer set search_path='' as $$
declare w global_private.employee_work; previous global_private.employee_work_results; version_no integer;
begin
 select * into w from global_private.employee_work where id=item and org_id=target and employee=auth.uid() for update;
 if not found or not global_private.allowed(target,'M21','work.submit') then raise insufficient_privilege; end if;
 select * into previous from global_private.employee_work_results where id=attempt;
 if found then
   if (previous.work_id,previous.actual,previous.proof) is not distinct from(item,observed,trim(evidence)) then return; end if; raise unique_violation;
 end if;
 if w.starts>(now() at time zone 'UTC')::date or (w.kind='measure')<>(observed is not null) then raise check_violation; end if;
 select coalesce(max(revision),0)+1 into version_no from global_private.employee_work_results where work_id=item;
 insert into global_private.employee_work_results(id,work_id,revision,actual,proof) values(attempt,item,version_no,observed,trim(evidence));
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||w.kind||'_submitted',attempt);
end $$;
create function public.global_work_review(target uuid,item uuid,choice text,evidence text) returns void
language plpgsql security definer set search_path='' as $$
declare w global_private.employee_work; r global_private.employee_work_results;
begin
 select a.* into w from global_private.employee_work a join global_private.employee_work_results b on b.work_id=a.id
 where b.id=item and a.org_id=target and a.employee<>auth.uid();
 if not found or not global_private.allowed(target,'M21',w.kind||'.review') then raise insufficient_privilege; end if;
 select * into strict r from global_private.employee_work_results where id=item for update;
 if choice is null or choice not in('accepted','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if r.decision is not null then
   if (r.decision,r.reviewer,r.review_note) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if; raise check_violation;
 end if;
 update global_private.employee_work_results set decision=choice,review_note=trim(evidence),reviewer=auth.uid(),reviewed_at=clock_timestamp() where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||w.kind||'_'||choice,item);
end $$;
create function public.global_employee_work_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from unnest(array['task.assign','task.review','measure.assign','measure.review','work.submit']) p where global_private.allowed(target,'M21',p))
$$;
create function public.global_employee_work_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tasks boolean:=global_private.allowed(target,'M21','task.assign'); measures boolean:=global_private.allowed(target,'M21','measure.assign');
begin
 if not public.global_employee_work_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('tasks',tasks,'measures',measures,'people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'label',m.designation)
 order by m.designation,m.person_id),'[]') from public.memberships m where (tasks or measures) and m.org_id=target and m.active and m.person_id<>auth.uid()),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'kind',w.kind,'employee',w.employee,'title',w.title,'starts',w.starts,'due',w.due,'source',w.source,
 'unit',w.unit,'target',w.threshold::text,'direction',w.direction,'submit',w.employee=auth.uid() and global_private.allowed(target,'M21','work.submit')
 and w.starts<=(now() at time zone 'UTC')::date and not exists(select from global_private.employee_work_results z where z.work_id=w.id and z.decision is distinct from 'returned'),
 'results',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'actual',r.actual::text,'proof',r.proof,'decision',r.decision,'note',r.review_note,
 'met',case when r.decision='accepted' and w.kind='measure' then case when w.direction='minimum' then r.actual>=w.threshold else r.actual<=w.threshold end end,
 'review',r.decision is null and w.employee<>auth.uid() and global_private.allowed(target,'M21',w.kind||'.review')) order by r.revision),'[]')
 from global_private.employee_work_results r where r.work_id=w.id)) order by w.due desc,w.id),'[]')
 from global_private.employee_work w where w.org_id=target and ((w.employee=auth.uid() and global_private.allowed(target,'M21','work.submit'))
 or (w.assigner=auth.uid() and global_private.allowed(target,'M21',w.kind||'.assign')) or global_private.allowed(target,'M21',w.kind||'.review'))));
end $$;
revoke all on function public.global_work_assign(uuid,uuid,uuid,text,text,date,date,text,text,numeric,text),public.global_work_submit(uuid,uuid,uuid,numeric,text),
 public.global_work_review(uuid,uuid,text,text),public.global_employee_work_access(uuid),public.global_employee_work_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_work_assign(uuid,uuid,uuid,text,text,date,date,text,text,numeric,text),public.global_work_submit(uuid,uuid,uuid,numeric,text),
 public.global_work_review(uuid,uuid,text,text),public.global_employee_work_access(uuid),public.global_employee_work_desk(uuid) to authenticated;
commit;
