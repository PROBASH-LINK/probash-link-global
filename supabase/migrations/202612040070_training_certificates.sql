begin;
create table global_private.training_certificates (
 id uuid primary key default gen_random_uuid(), training_id uuid not null unique references global_private.staff_training,
 org_id uuid not null, learner uuid not null, course text not null, revision integer not null, evidence text not null,
 assessment text not null, assessor uuid not null references auth.users, issuer uuid not null references auth.users,
 issued_at timestamptz not null default clock_timestamp(), check(learner<>assessor and learner<>issuer),
 foreign key(org_id,learner) references public.memberships
);
alter table global_private.training_certificates enable row level security;
revoke all on global_private.training_certificates from public,anon,authenticated;
create function public.global_training_certify(target uuid,item uuid,expected integer) returns uuid language plpgsql security definer set search_path='' as $$
declare t global_private.staff_training; c global_private.training_certificates;
begin
 if not global_private.allowed(target,'M21','training.manage') then raise insufficient_privilege; end if;
 select a.* into t from global_private.staff_training a join public.memberships m on (m.org_id,m.person_id)=(a.org_id,a.learner)
 where a.id=item and a.org_id=target and m.active and a.learner<>auth.uid() and a.reviewer<>a.learner and a.state='ready'
 and a.evidence is not null and a.decision_ref is not null for update of a;
 if not found then raise insufficient_privilege; end if;
 if t.revision is distinct from expected then raise serialization_failure; end if;
 select * into c from global_private.training_certificates where training_id=item;
 if found then return c.id; end if;
 insert into global_private.training_certificates(training_id,org_id,learner,course,revision,evidence,assessment,assessor,issuer)
 values(t.id,target,t.learner,t.course_ref,t.revision,t.evidence,t.decision_ref,t.reviewer,auth.uid()) returning * into c;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'training.certificate_issued',c.id);
 return c.id;
end $$;
create function public.global_training_certificate(target uuid,certificate uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c global_private.training_certificates;
begin
 select * into c from global_private.training_certificates where id=certificate and org_id=target and
 ((learner=auth.uid() and global_private.allowed(target,'M21','training.learn')) or global_private.allowed(target,'M21','training.manage'));
 if not found then raise insufficient_privilege; end if;
 return jsonb_build_object('id',c.id,'learner',c.learner,'course',c.course,'issued',c.issued_at,'assessment',c.assessment,'revision',c.revision);
end $$;
alter function public.global_training_desk(uuid) set schema global_private;
revoke all on function global_private.global_training_desk(uuid) from public,anon,authenticated;
create function public.global_training_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d jsonb:=global_private.global_training_desk(target);
begin
 return jsonb_set(d,'{tasks}',(select coalesce(jsonb_agg(x.task || jsonb_build_object('certificate',c.id,
 'canIssue',c.id is null and t.state='ready' and t.learner<>auth.uid() and global_private.allowed(target,'M21','training.manage'))
 order by x.pos),'[]') from jsonb_array_elements(d->'tasks') with ordinality x(task,pos)
 join global_private.staff_training t on t.id=(x.task->>'id')::uuid left join global_private.training_certificates c on c.training_id=t.id));
end $$;
revoke all on function public.global_training_certify(uuid,uuid,integer),public.global_training_certificate(uuid,uuid),public.global_training_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_training_certify(uuid,uuid,integer),public.global_training_certificate(uuid,uuid),public.global_training_desk(uuid) to authenticated;
commit;
