begin;
create table global_private.shift_requests (
  id uuid primary key,
  shift_id uuid not null references global_private.employee_shifts,
  kind text not null check(kind in ('leave','overtime')),
  attendance_id uuid references global_private.attendance_intervals,
  employee uuid not null references auth.users,
  evidence text not null check(length(evidence) between 4 and 180),
  requested_at timestamptz not null default clock_timestamp(),
  decision text check(decision in ('approved','declined')),
  reviewer uuid references auth.users,
  reviewed_at timestamptz,
  review_note text check(length(review_note) between 4 and 180),
  worked tstzrange,
  extra tstzmultirange,
  check((kind='overtime')=(attendance_id is not null)),
  check((kind='overtime')=(worked is not null and extra is not null)),
  check(reviewer<>employee)
);
create unique index shift_leave_open on global_private.shift_requests(shift_id)
  where kind='leave' and decision is distinct from 'declined';
create unique index overtime_pending on global_private.shift_requests(attendance_id)
  where kind='overtime' and decision is null;
alter table global_private.shift_requests enable row level security;
revoke all on global_private.shift_requests from public,anon,authenticated;

create function global_private.overtime_basis(s global_private.employee_shifts,h global_private.effective_timesheets)
returns tstzmultirange language sql stable set search_path='' as $$
 select case when h.org_id=s.org_id and h.employee=s.employee and h.ends is not null and h.ends<=now()
 and h.starts<s.ends and h.ends>s.starts then
 tstzmultirange(tstzrange(h.starts,h.ends,'[)')) - coalesce((select range_agg(tstzrange(x.starts,x.ends,'[)'))
 from global_private.employee_shifts x where x.org_id=s.org_id and x.employee=s.employee and x.starts<h.ends and x.ends>h.starts),'{}'::tstzmultirange) end
$$;
create view global_private.authorized_overtime as
 select distinct on(r.attendance_id) r.id,r.attendance_id,s.org_id,r.employee,r.reviewed_at,
   (select sum(extract(epoch from upper(a)-lower(a))) from unnest(r.extra) a) as seconds
 from global_private.shift_requests r join global_private.employee_shifts s on s.id=r.shift_id
 join global_private.effective_timesheets h on h.id=r.attendance_id
 where r.decision='approved' and r.worked=tstzrange(h.starts,h.ends,'[)') and r.extra=global_private.overtime_basis(s,h)
 order by r.attendance_id,r.reviewed_at desc,r.id;
revoke all on global_private.authorized_overtime from public,anon,authenticated;
revoke all on function global_private.overtime_basis(global_private.employee_shifts,global_private.effective_timesheets) from public,anon,authenticated;

create function public.global_shift_request(target uuid,shift_item uuid,attempt uuid,operation text,interval_item uuid,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare s global_private.employee_shifts; h global_private.effective_timesheets; prior global_private.shift_requests; extra_time tstzmultirange; actual tstzrange;
begin
 if not public.global_attendance_access(target) then raise insufficient_privilege; end if;
 select * into s from global_private.employee_shifts where id=shift_item and employee=auth.uid() and org_id=target;
 if not found then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||auth.uid()::text,41));
 select * into prior from global_private.shift_requests where id=attempt;
 if found then
   if (prior.shift_id,prior.employee,prior.kind,prior.attendance_id,prior.evidence) is not distinct from
     (s.id,auth.uid(),operation,interval_item,trim(evidence)) then return; end if;
   raise unique_violation;
 end if;
 if operation='leave' and interval_item is null and s.starts>now() then null;
 elsif operation='overtime' and interval_item is not null then
   select * into h from global_private.effective_timesheets where id=interval_item and org_id=target and employee=auth.uid();
   if not found then raise insufficient_privilege; end if;
   extra_time:=global_private.overtime_basis(s,h);
   if extra_time is null or isempty(extra_time) or exists(select from global_private.authorized_overtime a where a.attendance_id=h.id) then raise check_violation; end if;
   actual:=tstzrange(h.starts,h.ends,'[)');
 else raise check_violation; end if;
 insert into global_private.shift_requests(id,shift_id,kind,attendance_id,employee,evidence,worked,extra)
 values(attempt,s.id,operation,interval_item,auth.uid(),trim(evidence),actual,extra_time);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||operation||'_requested',attempt);
end $$;

create function public.global_shift_decide(target uuid,item uuid,choice text,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.shift_requests; s global_private.employee_shifts; h global_private.effective_timesheets;
begin
 select x.* into r from global_private.shift_requests x join global_private.employee_shifts y on y.id=x.shift_id
 where x.id=item and y.org_id=target and x.employee<>auth.uid() for update of x;
 if not found or not global_private.allowed(target,'M21',r.kind||'.review') then raise insufficient_privilege; end if;
 if choice is null or choice not in('approved','declined') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if r.decision is not null then
   if (r.decision,r.reviewer,r.review_note) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if;
   raise check_violation;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||r.employee::text,41));
 select * into strict s from global_private.employee_shifts where id=r.shift_id;
 if choice='approved' then
   if r.kind='leave' and s.starts<=now() then raise check_violation; end if;
   if r.kind='overtime' then
     select * into strict h from global_private.effective_timesheets where id=r.attendance_id;
     if r.worked is distinct from tstzrange(h.starts,h.ends,'[)') or r.extra is distinct from global_private.overtime_basis(s,h) then raise check_violation; end if;
   end if;
 end if;
 update global_private.shift_requests set decision=choice,reviewer=auth.uid(),reviewed_at=clock_timestamp(),review_note=trim(global_shift_decide.evidence) where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||r.kind||'_'||choice,item);
end $$;

create function public.global_shift_requests_desk(target uuid,period_start timestamptz) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare staff boolean:=public.global_attendance_access(target); lr boolean:=global_private.allowed(target,'M21','leave.review');
 ot boolean:=global_private.allowed(target,'M21','overtime.review'); payroll boolean:=global_private.allowed(target,'M21','payroll.prepare');
begin
 if not(staff or lr or ot or payroll) or period_start is null or not isfinite(period_start) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'duty',s.duty,'starts',s.starts,'ends',s.ends,'employee',s.employee,
   'canLeave',staff and s.employee=auth.uid() and s.starts>now() and not exists(select from global_private.shift_requests r where r.shift_id=s.id and r.kind='leave' and r.decision is distinct from 'declined'),
   'intervals',case when staff and s.employee=auth.uid() then (select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'starts',h.starts,'ends',h.ends) order by h.starts),'[]')
      from global_private.effective_timesheets h where h.org_id=target and h.employee=s.employee and not isempty(global_private.overtime_basis(s,h))
      and not exists(select from global_private.authorized_overtime a where a.attendance_id=h.id)
      and not exists(select from global_private.shift_requests r where r.attendance_id=h.id and r.decision is null)) else '[]'::jsonb end,
   'requests',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'decision',r.decision,'reason',r.evidence,'note',r.review_note,
      'canReview',r.employee<>auth.uid() and r.decision is null and ((lr and r.kind='leave') or (ot and r.kind='overtime')),
      'approvedSeconds',(select seconds from global_private.authorized_overtime a where a.id=r.id),
      'claimedSeconds',(select sum(extract(epoch from upper(t)-lower(t))) from unnest(r.extra) t)) order by r.requested_at),'[]')
    from global_private.shift_requests r where r.shift_id=s.id and ((staff and r.employee=auth.uid()) or (lr and r.kind='leave') or (ot and r.kind='overtime')
    or (payroll and r.kind='overtime' and r.decision='approved')))) order by s.starts),'[]')
 from global_private.employee_shifts s where s.org_id=target and s.starts<period_start+interval '7 days' and s.ends>period_start
 and ((staff and s.employee=auth.uid()) or exists(select from global_private.shift_requests r where r.shift_id=s.id
 and ((lr and r.kind='leave') or (ot and r.kind='overtime') or (payroll and r.kind='overtime' and r.decision='approved')))));
end $$;
alter function public.global_timesheet_desk(uuid,timestamptz) set schema global_private;
revoke all on function global_private.global_timesheet_desk(uuid,timestamptz) from public,anon,authenticated;
create function public.global_timesheet_desk(target uuid,period_start timestamptz) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare desk jsonb:=global_private.global_timesheet_desk(target,period_start);
begin
 return jsonb_set(desk,'{shifts}',(select coalesce(jsonb_agg(x.shift || jsonb_build_object('onLeave',exists(
   select from global_private.shift_requests r where r.shift_id=(x.shift->>'id')::uuid and r.kind='leave' and r.decision='approved'))
   order by x.position),'[]') from jsonb_array_elements(desk->'shifts') with ordinality x(shift,position)));
end $$;
revoke all on function public.global_timesheet_desk(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.global_timesheet_desk(uuid,timestamptz) to authenticated;

create function public.global_shift_requests_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.global_attendance_access(target) or global_private.allowed(target,'M21','leave.review')
 or global_private.allowed(target,'M21','overtime.review') or global_private.allowed(target,'M21','payroll.prepare')
$$;
revoke all on function public.global_shift_request(uuid,uuid,uuid,text,uuid,text),public.global_shift_decide(uuid,uuid,text,text),
 public.global_shift_requests_desk(uuid,timestamptz),public.global_shift_requests_access(uuid) from public,anon,authenticated;
grant execute on function public.global_shift_request(uuid,uuid,uuid,text,uuid,text),public.global_shift_decide(uuid,uuid,text,text),
 public.global_shift_requests_desk(uuid,timestamptz),public.global_shift_requests_access(uuid) to authenticated;
commit;
