begin;
create table global_private.employee_exits (
 id uuid primary key, org_id uuid not null, employee uuid not null, effective date not null check(isfinite(effective)),
 authority_ref text not null check(length(authority_ref) between 4 and 180), handover_ref text not null check(length(handover_ref) between 4 and 180),
 maker uuid not null references auth.users, checker uuid references auth.users, decision text check(decision in('completed','returned')),
 proof text check(length(proof) between 4 and 180), created_at timestamptz not null default clock_timestamp(),decided_at timestamptz,
 prior_designation text, prior_unit uuid, prior_grants jsonb, invitations_ended integer, foreign key(org_id,employee) references public.memberships,
 check(maker<>employee and checker<>employee and maker<>checker)
);
create unique index employee_open_exit on global_private.employee_exits(org_id,employee) where decision is null;
alter table global_private.employee_exits enable row level security;
revoke all on global_private.employee_exits from public,anon,authenticated;
create function public.global_employee_exit_prepare(target uuid,person uuid,attempt uuid,from_day date,authority text,handover text)
returns void language plpgsql security definer set search_path='' as $$
declare prev global_private.employee_exits;
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' or not global_private.allowed(target,'M21','exit.prepare') or auth.uid()=person
 or exists(select from public.executive_assignments where person_id=person and active) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text||person::text,77));
 select * into prev from global_private.employee_exits where id=attempt;
 if found then
   if (prev.org_id,prev.employee,prev.effective,prev.authority_ref,prev.handover_ref,prev.maker) is not distinct from
    (target,person,from_day,trim(authority),trim(handover),auth.uid()) then return; end if; raise unique_violation;
 end if;
 if not exists(select from public.memberships where org_id=target and person_id=person and active) then raise insufficient_privilege; end if;
 insert into global_private.employee_exits(id,org_id,employee,effective,authority_ref,handover_ref,maker)
 values(attempt,target,person,from_day,trim(authority),trim(handover),auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.exit_proposed',attempt);
end $$;
create function public.global_employee_exit_decide(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare e global_private.employee_exits; m public.memberships; grants_before jsonb; n integer; stamp timestamptz:=clock_timestamp();
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' or not global_private.allowed(target,'M21','exit.review') then raise insufficient_privilege; end if;
 select * into e from global_private.employee_exits where id=item and org_id=target and auth.uid() not in(maker,employee) for update;
 if not found or exists(select from public.executive_assignments where person_id=e.employee and active) then raise insufficient_privilege; end if;
 if choice is null or choice not in('completed','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if e.decision is not null then
   if (e.decision,e.checker,e.proof) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if; raise check_violation;
 end if;
 if choice='completed' then
   if e.effective>(stamp at time zone 'UTC')::date then raise check_violation; end if;
   perform pg_advisory_xact_lock(hashtextextended(target::text,16));
   select * into m from public.memberships where org_id=target and person_id=e.employee and active for update;
   if not found then raise insufficient_privilege; end if;
   select coalesce(jsonb_agg(jsonb_build_object('permission',g.permission,'until',g.expires_at) order by g.permission),'[]') into grants_before
    from public.permission_grants g where g.org_id=target and g.person_id=e.employee;
   update public.permission_grants set expires_at=stamp where org_id=target and person_id=e.employee and (expires_at is null or expires_at>stamp);
   update public.staff_invitations set status='revoked' where org_id=target and status='pending' and
    (issuer=e.employee or email=(select lower(email) from auth.users where id=e.employee));
   get diagnostics n=row_count;
   update public.memberships set active=false,placement_revision=placement_revision+1 where org_id=target and person_id=e.employee;
 end if;
 update global_private.employee_exits set checker=auth.uid(),decision=choice,proof=trim(evidence),decided_at=stamp,prior_designation=m.designation,
 prior_unit=m.unit_id,prior_grants=grants_before,invitations_ended=n where id=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.exit_'||choice,item);
end $$;
create function public.global_employee_exit_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M21','exit.prepare') or global_private.allowed(target,'M21','exit.review')
$$;
create function public.global_employee_exit_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare prep boolean:=global_private.allowed(target,'M21','exit.prepare'); can_review boolean:=global_private.allowed(target,'M21','exit.review');
begin
 if (auth.jwt()->>'aal') is distinct from 'aal2' or not public.global_employee_exit_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'designation',m.designation) order by m.person_id),'[]')
 from public.memberships m where prep and m.org_id=target and m.active and m.person_id<>auth.uid() and not exists(select from public.executive_assignments x where x.person_id=m.person_id and x.active)),
 'exits',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'employee',e.employee,'effective',e.effective,'authority',e.authority_ref,'handover',e.handover_ref,
 'decision',e.decision,'proof',e.proof,'decided',e.decided_at,'ended',e.invitations_ended,'review',can_review and auth.uid() not in(e.maker,e.employee) and e.decision is null,
 'due',e.effective<=(now() at time zone 'UTC')::date) order by e.created_at desc),'[]') from global_private.employee_exits e where e.org_id=target and (can_review or (prep and e.maker=auth.uid()))));
end $$;
revoke all on function public.global_employee_exit_prepare(uuid,uuid,uuid,date,text,text),public.global_employee_exit_decide(uuid,uuid,text,text),
 public.global_employee_exit_access(uuid),public.global_employee_exit_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_employee_exit_prepare(uuid,uuid,uuid,date,text,text),public.global_employee_exit_decide(uuid,uuid,text,text),
 public.global_employee_exit_access(uuid),public.global_employee_exit_desk(uuid) to authenticated;
commit;
