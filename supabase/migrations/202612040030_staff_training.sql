begin;
create table global_private.staff_training (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, learner uuid not null,
  course_ref text not null check(length(trim(course_ref)) between 4 and 100),
  due_on date not null, assigned_by uuid not null references auth.users,
  evidence text check(length(trim(evidence)) between 4 and 160), decision_ref text check(length(trim(decision_ref)) between 4 and 160),
  reviewer uuid references auth.users, state text not null default 'assigned' check(state in ('assigned','submitted','returned','ready')),
  revision integer not null default 0, unique(org_id,learner,course_ref),
  foreign key(org_id,learner) references public.memberships(org_id,person_id),
  check(assigned_by<>learner and reviewer<>learner)
);
alter table global_private.staff_training enable row level security;
revoke all on global_private.staff_training from public,anon,authenticated;

create function public.global_training_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select global_private.allowed(target,'M21','training.manage') or global_private.allowed(target,'M21','training.learn')
$$;
create function public.global_training_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=global_private.allowed(target,'M21','training.manage');
begin
  if not public.global_training_access(target) then raise insufficient_privilege; end if;
  return jsonb_build_object('learners',case when manager then (select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.person_id,'name',coalesce(nullif(p.display_name,''),nullif(m.designation,''),'Employee')) order by m.person_id),'[]'::jsonb)
    from public.memberships m join public.permission_grants g on (g.org_id,g.person_id)=(m.org_id,m.person_id)
    left join global_private.account_profiles p on p.person_id=m.person_id where m.org_id=target and m.active and m.person_id<>auth.uid()
    and g.permission='training.learn' and (g.expires_at is null or g.expires_at>now())
    and not exists(select 1 from public.executive_assignments where person_id=m.person_id and active)) else '[]'::jsonb end,
    'tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'name',coalesce(nullif(p.display_name,''),m.designation),
      'course',t.course_ref,'due',t.due_on,'state',t.state,'revision',t.revision,'proof',t.evidence,'decision',t.decision_ref,
      'submit',t.learner=auth.uid() and global_private.allowed(target,'M21','training.learn') and t.state in ('assigned','returned'),
      'review',manager and t.learner<>auth.uid() and t.state='submitted') order by t.due_on,t.id),'[]'::jsonb)
      from global_private.staff_training t join public.memberships m on (m.org_id,m.person_id)=(t.org_id,t.learner) and m.active
      left join global_private.account_profiles p on p.person_id=t.learner
      where t.org_id=target and (manager or t.learner=auth.uid())));
end $$;
create function public.global_training_assign(target uuid,person uuid,course text,due date) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  if not global_private.allowed(target,'M21','training.manage') or auth.uid()=person or due is null or not isfinite(due) or due<current_date
    or course is null or length(trim(course)) not between 4 and 100 then raise insufficient_privilege; end if;
  perform 1 from public.memberships m join public.permission_grants g on (m.org_id,m.person_id)=(g.org_id,g.person_id)
    where m.org_id=target and m.person_id=person and m.active and g.permission='training.learn' and (g.expires_at is null or g.expires_at>now())
    and not exists(select 1 from public.executive_assignments where person_id=person and active) for share of m,g;
  if not found then raise insufficient_privilege; end if;
  insert into global_private.staff_training(org_id,learner,course_ref,due_on,assigned_by) values(target,person,trim(course),due,auth.uid())
    on conflict(org_id,learner,course_ref) do nothing returning id into saved;
  if saved is null then
    select id into saved from global_private.staff_training where org_id=target and learner=person and course_ref=trim(course) and due_on=due and assigned_by=auth.uid();
    if not found then raise exception 'Assignment changed' using errcode='40001'; end if;
  else insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'training.assigned',saved); end if;
  return saved;
end $$;
create function public.global_training_step(target uuid,item uuid,expected integer,operation text,proof text) returns void language plpgsql security definer set search_path='' as $$
declare t global_private.staff_training;
begin
  if not public.global_training_access(target) or proof is null or length(trim(proof)) not between 4 and 160 then raise insufficient_privilege; end if;
  select t0.* into t from global_private.staff_training t0 join public.memberships m on (m.org_id,m.person_id)=(t0.org_id,t0.learner)
    where t0.org_id=target and t0.id=item and m.active and not exists(select 1 from public.executive_assignments where person_id=t0.learner and active)
    for update of t0;
  if not found then raise insufficient_privilege; end if;
  if operation='submit' and global_private.allowed(target,'M21','training.learn') and t.learner=auth.uid() and t.state in ('assigned','returned') then
    update global_private.staff_training set evidence=trim(proof),decision_ref=null,reviewer=null,state='submitted',revision=revision+1 where id=item and revision=expected;
  elsif operation in ('ready','return') and global_private.allowed(target,'M21','training.manage') and t.learner<>auth.uid() and t.state='submitted' then
    update global_private.staff_training set decision_ref=trim(proof),reviewer=auth.uid(),state=case when operation='ready' then 'ready' else 'returned' end,revision=revision+1 where id=item and revision=expected;
  else raise insufficient_privilege; end if;
  if not found then raise exception 'Training record changed' using errcode='40001'; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'training.'||operation,item);
end $$;
revoke all on function public.global_training_access(uuid),public.global_training_desk(uuid),public.global_training_assign(uuid,uuid,text,date),public.global_training_step(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.global_training_access(uuid),public.global_training_desk(uuid),public.global_training_assign(uuid,uuid,text,date),public.global_training_step(uuid,uuid,integer,text,text) to authenticated;
commit;
