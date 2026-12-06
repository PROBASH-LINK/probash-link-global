begin;
create table global_private.personnel_changes (
 id uuid primary key, org_id uuid not null, employee uuid not null, kind text not null check(kind in('promotion','transfer')),
 old_title text, new_title text, old_unit uuid, new_unit uuid, old_unit_name text, new_unit_name text, prior_revision integer not null,
 effective date not null check(isfinite(effective)), evidence text not null check(length(evidence) between 4 and 180),
 maker uuid not null references auth.users, checker uuid references auth.users, decision text check(decision in('approved','returned')),
 review_note text check(length(review_note) between 4 and 180), reviewed_at timestamptz, applied_at timestamptz, applied_by uuid references auth.users,
 foreign key(org_id,employee) references public.memberships, foreign key(org_id,new_unit) references global_private.organization_units(org_id,id),
 check(employee<>maker and employee<>checker and maker<>checker),
 check((kind='promotion' and new_title is not null and length(new_title) between 2 and 100 and new_title is distinct from old_title and new_unit is not distinct from old_unit)
 or (kind='transfer' and new_title is not distinct from old_title and new_unit is distinct from old_unit))
);
create unique index personnel_one_open on global_private.personnel_changes(org_id,employee) where decision is distinct from 'returned' and applied_at is null;
alter table global_private.personnel_changes enable row level security;
revoke all on global_private.personnel_changes from public,anon,authenticated;
create function public.global_personnel_propose(target uuid,person uuid,attempt uuid,operation text,title text,unit uuid,from_day date,evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare m public.memberships; old global_private.personnel_changes; destination uuid; designation text; prior_name text; next_name text;
begin
 if operation is null or operation not in('promotion','transfer') or not global_private.allowed(target,'M21',operation||'.prepare')
 or auth.uid()=person or exists(select from public.executive_assignments where person_id=person and active) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text,16));
 select * into m from public.memberships where org_id=target and person_id=person and active for update;
 if not found then raise insufficient_privilege; end if;
 select * into old from global_private.personnel_changes where id=attempt;
 if found then
   if (old.org_id,old.employee,old.kind,old.maker,old.effective,old.evidence) is not distinct from(target,person,operation,auth.uid(),from_day,trim(evidence))
   and (operation='transfer' and old.new_unit is not distinct from unit and title is null or operation='promotion' and old.new_title=trim(title) and unit is null) then return; end if;
   raise unique_violation;
 end if;
 if from_day<current_date or (operation='transfer' and title is not null) or (operation='promotion' and unit is not null) then raise check_violation; end if;
 designation:=case when operation='promotion' then trim(title) else m.designation end;
 destination:=case when operation='transfer' then unit else m.unit_id end;
 select concat_ws(' / ',p.name,u.name) into prior_name from global_private.organization_units u left join global_private.organization_units p on p.id=u.parent_id where u.org_id=target and u.id=m.unit_id;
 if destination is not null then
   select concat_ws(' / ',p.name,u.name) into next_name from global_private.organization_units u left join global_private.organization_units p on p.id=u.parent_id
   where u.org_id=target and u.id=destination and u.active and (p.id is null or p.active);
   if not found then raise insufficient_privilege; end if;
 end if;
 insert into global_private.personnel_changes(id,org_id,employee,kind,old_title,new_title,old_unit,new_unit,old_unit_name,new_unit_name,prior_revision,effective,evidence,maker)
 values(attempt,target,person,operation,m.designation,designation,m.unit_id,destination,prior_name,next_name,m.placement_revision,from_day,trim(evidence),auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||operation||'_proposed',attempt);
end $$;
create function public.global_personnel_step(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare c global_private.personnel_changes; m public.memberships;
begin
 perform pg_advisory_xact_lock(hashtextextended(target::text,16));
 select * into c from global_private.personnel_changes where id=item and org_id=target for update;
 if not found or c.employee=auth.uid() or not global_private.allowed(target,'M21',c.kind||'.review') or (auth.jwt()->>'aal') is distinct from 'aal2'
 or exists(select from public.executive_assignments where person_id=c.employee and active) then raise insufficient_privilege; end if;
 if choice is null or choice not in('approved','returned','apply','cancel') then raise check_violation; end if;
 if choice='apply' and c.applied_at is not null then return; end if;
 if choice in('approved','returned') and c.decision is not null then
   if (c.decision,c.checker,c.review_note) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if; raise check_violation;
 end if;
 select * into m from public.memberships where org_id=target and person_id=c.employee and active for update;
 if not found then raise insufficient_privilege; end if;
 if choice in('approved','apply') and ((m.designation,m.unit_id,m.placement_revision) is distinct from(c.old_title,c.old_unit,c.prior_revision)
 or (c.new_unit is not null and not exists(select from global_private.organization_units u left join global_private.organization_units p on p.id=u.parent_id where u.id=c.new_unit and u.org_id=target and u.active and (p.id is null or p.active)))) then raise serialization_failure; end if;
 if choice='apply' then
   if c.decision is distinct from 'approved' or current_date<c.effective or auth.uid()=c.maker then raise insufficient_privilege; end if;
   update public.memberships set designation=c.new_title,unit_id=c.new_unit,placement_revision=placement_revision+1 where org_id=target and person_id=c.employee;
   update global_private.personnel_changes set applied_at=clock_timestamp(),applied_by=auth.uid() where id=item;
 elsif choice='cancel' then
   if c.decision is distinct from 'approved' or c.applied_at is not null or c.checker<>auth.uid() then raise insufficient_privilege; end if;
   if evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
   insert into global_private.personnel_cancellations values(item,auth.uid(),trim(evidence),clock_timestamp(),c.review_note,c.reviewed_at);
   update global_private.personnel_changes set decision='returned' where id=item;
 else
   if c.maker=auth.uid() or evidence is null or length(trim(evidence)) not between 4 and 180 then raise insufficient_privilege; end if;
   update global_private.personnel_changes set decision=choice,checker=auth.uid(),review_note=trim(global_personnel_step.evidence),reviewed_at=clock_timestamp() where id=item;
 end if;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'hr.'||c.kind||'_'||choice,item);
end $$;
create table global_private.personnel_cancellations (
 item uuid primary key references global_private.personnel_changes, actor uuid not null references auth.users,
 evidence text not null, cancelled_at timestamptz not null, original_note text not null, approved_at timestamptz not null
);
alter table global_private.personnel_cancellations enable row level security;
revoke all on global_private.personnel_cancellations from public,anon,authenticated;
create function public.global_personnel_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from unnest(array['promotion.prepare','promotion.review','transfer.prepare','transfer.review','terms.self']) p where global_private.allowed(target,'M21',p))
$$;
create function public.global_personnel_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare promote boolean:=global_private.allowed(target,'M21','promotion.prepare'); transfer_ok boolean:=global_private.allowed(target,'M21','transfer.prepare');
begin
 if not public.global_personnel_access(target) then raise insufficient_privilege; end if;
 return jsonb_build_object('promote',promote,'transfer',transfer_ok,'people',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'name',m.designation) order by m.person_id),'[]') from public.memberships m where (promote or transfer_ok) and m.org_id=target and m.active and m.person_id<>auth.uid() and not exists(select from public.executive_assignments x where x.person_id=m.person_id and x.active)),
 'units',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',concat_ws(' / ',p.name,u.name)) order by p.name,u.name),'[]') from global_private.organization_units u left join global_private.organization_units p on p.id=u.parent_id where transfer_ok and u.org_id=target and u.active and (p.id is null or p.active)),
 'changes',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'employee',c.employee,'kind',c.kind,'old',case when c.kind='promotion' then c.old_title else c.old_unit_name end,'new',case when c.kind='promotion' then c.new_title else c.new_unit_name end,'effective',c.effective,'evidence',c.evidence,'decision',c.decision,'note',c.review_note,'applied',c.applied_at,'cancelled',v.evidence,
 'review',c.decision is null and auth.uid() not in(c.employee,c.maker) and global_private.allowed(target,'M21',c.kind||'.review'),
 'apply',c.decision='approved' and c.applied_at is null and c.effective<=current_date and auth.uid() not in(c.employee,c.maker) and global_private.allowed(target,'M21',c.kind||'.review'),
 'cancel',c.decision='approved' and c.applied_at is null and c.checker=auth.uid() and global_private.allowed(target,'M21',c.kind||'.review')) order by c.effective desc,c.id),'[]')
 from global_private.personnel_changes c left join global_private.personnel_cancellations v on v.item=c.id where c.org_id=target and ((c.employee=auth.uid() and global_private.allowed(target,'M21','terms.self')) or (c.maker=auth.uid() and global_private.allowed(target,'M21',c.kind||'.prepare')) or global_private.allowed(target,'M21',c.kind||'.review'))));
end $$;
revoke all on function public.global_personnel_propose(uuid,uuid,uuid,text,text,uuid,date,text),public.global_personnel_step(uuid,uuid,text,text),
 public.global_personnel_access(uuid),public.global_personnel_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_personnel_propose(uuid,uuid,uuid,text,text,uuid,date,text),public.global_personnel_step(uuid,uuid,text,text),
 public.global_personnel_access(uuid),public.global_personnel_desk(uuid) to authenticated;
commit;
