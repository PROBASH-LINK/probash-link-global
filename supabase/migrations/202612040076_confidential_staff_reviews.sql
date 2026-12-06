begin;
create table global_private.staff_proceedings (
 id uuid primary key, org_id uuid not null, kind text not null check(kind in('grievance','discipline')),
 opener uuid not null, subject uuid, examiner uuid not null, initial_examiner uuid not null, statement text not null check(length(statement) between 10 and 1600),
 evidence text not null check(length(evidence) between 4 and 180), opened_at timestamptz not null default clock_timestamp(),
 foreign key(org_id,opener) references public.memberships, foreign key(org_id,subject) references public.memberships,
 foreign key(org_id,examiner) references public.memberships,check(opener<>examiner and subject<>examiner and subject<>opener),check(kind<>'discipline' or subject is not null)
);
create table global_private.staff_proceeding_events (
 request_id uuid primary key, proceeding uuid not null references global_private.staff_proceedings, revision integer not null,
 actor uuid not null references auth.users, operation text not null check(operation in('response','reassign','decision')),detail text not null check(length(detail) between 4 and 1600),
 proof text not null check(length(proof) between 4 and 180), next_examiner uuid references auth.users,
 recorded_at timestamptz not null default clock_timestamp(),unique(proceeding,revision)
);
create unique index staff_one_disposition on global_private.staff_proceeding_events(proceeding) where operation='decision';
alter table global_private.staff_proceedings enable row level security;
alter table global_private.staff_proceeding_events enable row level security;
revoke all on global_private.staff_proceedings,global_private.staff_proceeding_events from public,anon,authenticated;
create function global_private.staff_examiner_eligible(target uuid,person uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.memberships m join auth.users u on u.id=m.person_id join public.permission_grants g on (g.org_id,g.person_id)=(m.org_id,m.person_id)
 where m.org_id=target and m.person_id=person and m.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 and g.permission='staffcase.review' and (g.expires_at is null or g.expires_at>now()))
$$;
revoke all on function global_private.staff_examiner_eligible(uuid,uuid) from public,anon,authenticated;
create function public.global_staff_case_open(target uuid,attempt uuid,category text,person uuid,reviewer uuid,details text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare c global_private.staff_proceedings;
begin
 if category is null or category not in('grievance','discipline') or not global_private.allowed(target,'M21',category||'.open')
 or (auth.jwt()->>'aal') is distinct from 'aal2' or reviewer=auth.uid() or person=auth.uid() or reviewer=person then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,76));
 select * into c from global_private.staff_proceedings where id=attempt;
 if found then
   if(c.org_id,c.kind,c.opener,c.subject,c.initial_examiner,c.statement,c.evidence) is not distinct from
   (target,category,auth.uid(),person,reviewer,trim(details),trim(proof)) then return; end if;raise unique_violation;
 end if;
 if not global_private.staff_examiner_eligible(target,reviewer) or (person is not null and not exists(select from public.memberships where org_id=target and person_id=person and active))
 or (category='discipline' and (person is null or not exists(select from public.permission_grants g where g.org_id=target and g.person_id=person and g.permission='terms.self' and (g.expires_at is null or g.expires_at>now())) or exists(select from public.executive_assignments where person_id=person and active))) then raise insufficient_privilege; end if;
 insert into global_private.staff_proceedings(id,org_id,kind,opener,subject,examiner,initial_examiner,statement,evidence)
 values(attempt,target,category,auth.uid(),person,reviewer,reviewer,trim(details),trim(proof));
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.private_review_opened',attempt);
end $$;
create function public.global_staff_case_event(target uuid,item uuid,attempt uuid,expected integer,action_name text,details text,proof text,replacement uuid)
returns void language plpgsql security definer set search_path='' as $$
declare c global_private.staff_proceedings; h global_private.staff_proceeding_events; rev integer;
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into c from global_private.staff_proceedings where org_id=target and id=item and
 ((opener=auth.uid() and global_private.allowed(target,'M21',kind||'.open')) or(examiner=auth.uid() and global_private.allowed(target,'M21','staffcase.review'))
 or(kind='discipline' and subject=auth.uid() and global_private.allowed(target,'M21','terms.self'))) for update;
 if not found then raise insufficient_privilege; end if;
 select * into h from global_private.staff_proceeding_events where request_id=attempt;
 if found then
   if(h.proceeding,h.actor,h.revision,h.operation,h.detail,h.proof,h.next_examiner) is not distinct from
   (item,auth.uid(),expected+1,action_name,trim(details),trim(proof),replacement) then return; end if;raise unique_violation;
 end if;
 select coalesce(max(revision),0) into rev from global_private.staff_proceeding_events where proceeding=item;
 if rev is distinct from expected or exists(select from global_private.staff_proceeding_events where proceeding=item and operation='decision') then raise serialization_failure; end if;
 if action_name='response' and replacement is null then
   if (c.kind='discipline' and c.subject is distinct from auth.uid()) or (c.kind='grievance' and c.opener<>auth.uid()) then raise insufficient_privilege; end if;
 elsif action_name='decision' and replacement is null then
   if c.examiner<>auth.uid() or not global_private.allowed(target,'M21','staffcase.review') or (c.kind='discipline' and not exists(
   select from global_private.staff_proceeding_events where proceeding=item and operation='response' and actor=c.subject)) then raise insufficient_privilege; end if;
 elsif action_name='reassign' and replacement is not null then
   if c.opener<>auth.uid() or not global_private.allowed(target,'M21',c.kind||'.open') or global_private.staff_examiner_eligible(target,c.examiner)
   or replacement=c.opener or replacement=c.subject or not global_private.staff_examiner_eligible(target,replacement) then raise insufficient_privilege; end if;
   update global_private.staff_proceedings set examiner=replacement where id=item;
 else raise check_violation; end if;
 insert into global_private.staff_proceeding_events(request_id,proceeding,revision,actor,operation,detail,proof,next_examiner)
 values(attempt,item,rev+1,auth.uid(),action_name,trim(details),trim(proof),replacement);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.private_review_'||action_name,item);
end $$;
create function public.global_staff_case_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from unnest(array['grievance.open','discipline.open','terms.self','staffcase.review']) p where global_private.allowed(target,'M21',p))
$$;
create function public.global_staff_case_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare grv boolean:=global_private.allowed(target,'M21','grievance.open'); disc boolean:=global_private.allowed(target,'M21','discipline.open');
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' or not public.global_staff_case_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('grievance',grv,'discipline',disc,'reviewers',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',m.designation)
 order by m.person_id),'[]') from public.memberships m where m.org_id=target and (grv or disc) and m.person_id<>auth.uid() and global_private.staff_examiner_eligible(target,m.person_id)),
 'cases',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'subject',c.subject,'examiner',c.examiner,'statement',c.statement,'evidence',c.evidence,
 'events',h.items,'revision',h.revision,'closed',h.closed,'respond',not h.closed and ((c.kind='grievance' and c.opener=auth.uid()) or(c.kind='discipline' and c.subject=auth.uid())),
 'decide',not h.closed and c.examiner=auth.uid() and (c.kind='grievance' or h.responded),
 'reassign',not h.closed and c.opener=auth.uid() and not global_private.staff_examiner_eligible(target,c.examiner)) order by c.opened_at desc),'[]')
 from global_private.staff_proceedings c cross join lateral(select coalesce(jsonb_agg(jsonb_build_object('action',e.operation,'details',e.detail,'proof',e.proof,'at',e.recorded_at) order by e.revision),'[]') as items,
 coalesce(max(e.revision),0) as revision,coalesce(bool_or(e.operation='decision'),false) as closed,coalesce(bool_or(e.operation='response' and e.actor=c.subject),false) as responded
 from global_private.staff_proceeding_events e where e.proceeding=c.id) h where c.org_id=target and ((c.opener=auth.uid() and global_private.allowed(target,'M21',c.kind||'.open')) or
 (c.examiner=auth.uid() and global_private.allowed(target,'M21','staffcase.review')) or(c.kind='discipline' and c.subject=auth.uid() and global_private.allowed(target,'M21','terms.self')))));
end $$;
revoke all on function public.global_staff_case_open(uuid,uuid,text,uuid,uuid,text,text),public.global_staff_case_event(uuid,uuid,uuid,integer,text,text,text,uuid),
 public.global_staff_case_access(uuid),public.global_staff_case_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_staff_case_open(uuid,uuid,text,uuid,uuid,text,text),public.global_staff_case_event(uuid,uuid,uuid,integer,text,text,text,uuid),
 public.global_staff_case_access(uuid),public.global_staff_case_desk(uuid) to authenticated;
commit;
