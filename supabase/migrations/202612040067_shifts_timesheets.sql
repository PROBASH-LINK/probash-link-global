begin;
create table global_private.employee_shifts (
  id uuid primary key, org_id uuid not null, employee uuid not null, starts timestamptz not null, ends timestamptz not null,
  zone text not null, duty text not null check(length(duty) between 2 and 140), scheduler uuid not null references auth.users,
  foreign key(org_id,employee) references public.memberships, check(isfinite(starts) and isfinite(ends) and starts<ends)
);
create table global_private.timesheet_corrections (
  id uuid primary key, interval_id uuid not null references global_private.attendance_intervals, version integer not null check(version>0),
  prior_start timestamptz not null, prior_end timestamptz not null, corrected_start timestamptz not null, corrected_end timestamptz not null,
  reason text not null check(length(reason) between 4 and 180), maker uuid not null references auth.users, reviewer uuid references auth.users,
  decision text check(decision in('approved','declined')), proof text check(length(proof) between 4 and 180),
  check(corrected_start<corrected_end and isfinite(corrected_start) and isfinite(corrected_end)), check(maker<>reviewer),unique(interval_id,version)
);
create unique index timesheet_open_correction on global_private.timesheet_corrections(interval_id) where decision is null;
alter table global_private.employee_shifts enable row level security;
alter table global_private.timesheet_corrections enable row level security;
revoke all on global_private.employee_shifts,global_private.timesheet_corrections from public,anon,authenticated;

create view global_private.effective_timesheets as
 select h.id,h.org_id,h.employee,h.started_at as original_start,h.ended_at as original_end,
   coalesce(a.corrected_start,h.started_at) as starts,coalesce(a.corrected_end,h.ended_at) as ends
 from global_private.attendance_intervals h left join lateral(select c.corrected_start,c.corrected_end from global_private.timesheet_corrections c
   where c.interval_id=h.id and c.decision='approved' order by c.version desc limit 1) a on true;
revoke all on global_private.effective_timesheets from public,anon,authenticated;
create function public.global_timesheet_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.global_attendance_access(target) or global_private.allowed(target,'M21','shift.manage') or global_private.allowed(target,'M21','timesheet.review')
$$;
create function public.global_shift_schedule(target uuid,person uuid,attempt uuid,starts_at timestamptz,ends_at timestamptz,business_zone text,assignment text)
returns void language plpgsql security definer set search_path='' as $$
declare s global_private.employee_shifts;
begin
  if not global_private.allowed(target,'M21','shift.manage') or not exists(select from public.memberships m join auth.users u on u.id=m.person_id
    where m.org_id=target and m.person_id=person and m.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
    then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||person::text,67));
  select * into s from global_private.employee_shifts where id=attempt;
  if found then
    if (s.org_id,s.employee,s.starts,s.ends,s.zone,s.duty,s.scheduler) is not distinct from
      (target,person,starts_at,ends_at,business_zone,trim(assignment),auth.uid()) then return; end if; raise unique_violation;
  end if;
  if starts_at<now() or ends_at<=starts_at or not exists(select from pg_timezone_names where name=business_zone)
    or exists(select from global_private.employee_shifts where org_id=target and employee=person and starts<ends_at and ends>starts_at) then raise check_violation; end if;
  insert into global_private.employee_shifts values(attempt,target,person,starts_at,ends_at,business_zone,trim(assignment),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.shift_scheduled',attempt);
end $$;

create function public.global_timesheet_correct(target uuid,item uuid,attempt uuid,starts_at timestamptz,ends_at timestamptz,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare h global_private.effective_timesheets; prior global_private.timesheet_corrections; v integer;
begin
  if not public.global_attendance_access(target) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||auth.uid()::text,41));
  select * into h from global_private.effective_timesheets where id=item and org_id=target and employee=auth.uid() and ends is not null;
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.timesheet_corrections where id=attempt;
  if found then
    if (prior.interval_id,prior.maker,prior.corrected_start,prior.corrected_end,prior.reason) is not distinct from
      (item,auth.uid(),starts_at,ends_at,trim(evidence)) then return; end if; raise unique_violation;
  end if;
  if ends_at>clock_timestamp() or (starts_at,ends_at) is not distinct from (h.starts,h.ends) then raise check_violation; end if;
  select coalesce(max(version),0)+1 into v from global_private.timesheet_corrections where interval_id=item;
  insert into global_private.timesheet_corrections(id,interval_id,version,prior_start,prior_end,corrected_start,corrected_end,reason,maker)
    values(attempt,item,v,h.starts,h.ends,starts_at,ends_at,trim(evidence),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.timesheet_correction_requested',attempt);
end $$;
create function public.global_timesheet_review(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare c global_private.timesheet_corrections; h global_private.effective_timesheets;
begin
  if not global_private.allowed(target,'M21','timesheet.review') or choice is null or choice not in('approved','declined') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise insufficient_privilege; end if;
  select t.* into c from global_private.timesheet_corrections t join global_private.attendance_intervals a on a.id=t.interval_id
    where t.id=item and a.org_id=target and t.maker<>auth.uid() for update of t;
  if not found then raise insufficient_privilege; end if;
  if c.decision is not null then
    if (c.decision,c.reviewer,c.proof) is not distinct from (choice,auth.uid(),trim(evidence)) then return; end if; raise insufficient_privilege;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||c.maker::text,41));
  select * into strict h from global_private.effective_timesheets where id=c.interval_id;
  if choice='approved' and ((h.starts,h.ends) is distinct from(c.prior_start,c.prior_end) or exists(select from global_private.effective_timesheets other
    where other.org_id=target and other.employee=c.maker and other.id<>h.id and other.starts<c.corrected_end and (other.ends is null or other.ends>c.corrected_start))) then raise check_violation; end if;
  update global_private.timesheet_corrections set decision=choice,reviewer=auth.uid(),proof=trim(evidence) where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.timesheet_'||choice,item);
end $$;
create function public.global_timesheet_desk(target uuid,period_start timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=global_private.allowed(target,'M21','shift.manage'); can_review boolean:=global_private.allowed(target,'M21','timesheet.review'); until_at timestamptz:=period_start+interval '7 days';
begin
  if not public.global_timesheet_access(target) or period_start is null or not isfinite(period_start) then raise insufficient_privilege; end if;
  return jsonb_build_object('manage',manager,'review',can_review,'people',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,
      'label',coalesce(nullif(m.designation,''),'Employee')) order by m.designation,m.person_id),'[]') from public.memberships m where m.org_id=target and m.active) else '[]'::jsonb end,
    'shifts',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'employee',s.employee,'duty',s.duty,'starts',s.starts,'ends',s.ends,'zone',s.zone) order by s.starts),'[]')
      from global_private.employee_shifts s where s.org_id=target and (manager or can_review or s.employee=auth.uid()) and s.starts<until_at and s.ends>period_start),
    'intervals',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'employee',h.employee,'own',h.employee=auth.uid(),'originalStart',h.original_start,
      'originalEnd',h.original_end,'starts',h.starts,'ends',h.ends,'corrections',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'version',c.version,'starts',c.corrected_start,
        'ends',c.corrected_end,'reason',c.reason,'decision',c.decision,'proof',c.proof,'canReview',can_review and c.maker<>auth.uid() and c.decision is null) order by c.version),'[]')
        from global_private.timesheet_corrections c where c.interval_id=h.id)) order by h.starts desc),'[]') from global_private.effective_timesheets h where h.org_id=target and (can_review or h.employee=auth.uid())
        and ((h.starts<until_at and coalesce(h.ends,'infinity')>period_start) or (h.original_start<until_at and coalesce(h.original_end,'infinity')>period_start))));
end $$;
revoke all on function public.global_timesheet_access(uuid),public.global_shift_schedule(uuid,uuid,uuid,timestamptz,timestamptz,text,text),
  public.global_timesheet_correct(uuid,uuid,uuid,timestamptz,timestamptz,text),public.global_timesheet_review(uuid,uuid,text,text),public.global_timesheet_desk(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.global_timesheet_access(uuid),public.global_shift_schedule(uuid,uuid,uuid,timestamptz,timestamptz,text,text),
  public.global_timesheet_correct(uuid,uuid,uuid,timestamptz,timestamptz,text),public.global_timesheet_review(uuid,uuid,text,text),public.global_timesheet_desk(uuid,timestamptz) to authenticated;
commit;
