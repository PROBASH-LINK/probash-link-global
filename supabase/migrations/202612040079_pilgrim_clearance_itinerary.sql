begin;
create table global_private.pilgrims (
 id uuid primary key, order_id uuid not null references global_private.pilgrimage_bookings, traveler_ref text not null check(length(traveler_ref) between 3 and 100),
 submitted_by uuid not null references auth.users, withdrawn_at timestamptz, withdrawal_ref text,unique(order_id,traveler_ref)
);
create table global_private.pilgrim_checks (
 id uuid primary key, pilgrim uuid not null references global_private.pilgrims, revision integer not null, documents text not null check(length(documents) between 4 and 180),
 visa_evidence text not null check(length(visa_evidence) between 4 and 180), visa_until date not null check(isfinite(visa_until)),maker uuid not null references auth.users,
 reviewer uuid references auth.users, decision text check(decision in('cleared','returned')),receipt text check(length(receipt) between 4 and 180),reviewed_at timestamptz,
 check(maker<>reviewer),unique(pilgrim,revision)
);
create unique index pilgrim_open_review on global_private.pilgrim_checks(pilgrim) where decision is distinct from 'returned';
create table global_private.pilgrim_groups (
 id uuid primary key, package uuid not null references global_private.pilgrimage_packages, group_ref text not null check(length(group_ref) between 3 and 100),
 flight text not null check(length(flight) between 4 and 180), hotel text not null check(length(hotel) between 4 and 180), transport text not null check(length(transport) between 4 and 180),
 support text not null check(length(support) between 4 and 180), support_from date not null, support_to date not null, maker uuid not null references auth.users,
 examiner uuid references auth.users, decision text check(decision in('approved','returned')),proof text check(length(proof) between 4 and 180),
 check(maker<>examiner),check(isfinite(support_from) and isfinite(support_to) and support_from<=support_to),unique(package,group_ref)
);
create table global_private.pilgrim_allocations (
 pilgrim uuid primary key references global_private.pilgrims, group_id uuid not null references global_private.pilgrim_groups,
 proof text not null check(length(proof) between 4 and 180),officer uuid not null references auth.users, assigned_at timestamptz not null default clock_timestamp()
);
alter table global_private.pilgrims enable row level security;
alter table global_private.pilgrim_checks enable row level security;
alter table global_private.pilgrim_groups enable row level security;
alter table global_private.pilgrim_allocations enable row level security;
revoke all on global_private.pilgrims,global_private.pilgrim_checks,global_private.pilgrim_groups,global_private.pilgrim_allocations from public,anon,authenticated;

create function global_private.pilgrim_open_order(item uuid) returns global_private.pilgrimage_packages language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages;
begin
 perform 1 from public.service_orders where id=item and status='accepted' for update;
 if not found then raise check_violation; end if;
 select x.* into p from global_private.pilgrimage_packages x join global_private.pilgrimage_bookings b on b.package_id=x.id
 where b.order_id=item and x.decision='approved' and x.revoked_at is null and x.departs>=current_date and x.licence_until>=x.returns_on for share of x;
 if not found then raise check_violation;end if;return p;
end $$;
revoke all on function global_private.pilgrim_open_order(uuid) from public,anon,authenticated;
create function public.global_pilgrim_submit(item uuid,person uuid,attempt uuid,traveler text,doc_ref text,visa_ref text,valid_to date)
returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; before_row global_private.pilgrims; c global_private.pilgrim_checks; v integer;
begin
 if not global_private.verified() or not exists(select from global_private.pilgrimage_bookings where order_id=item and customer=auth.uid()) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 select * into before_row from global_private.pilgrims where id=person;
 if found and (before_row.withdrawn_at is not null or (before_row.order_id,before_row.traveler_ref,before_row.submitted_by) is distinct from(item,trim(traveler),auth.uid())) then raise insufficient_privilege;end if;
 select * into c from global_private.pilgrim_checks where id=attempt;
 if found then
   if(c.pilgrim,c.maker,c.documents,c.visa_evidence,c.visa_until) is not distinct from(person,auth.uid(),trim(doc_ref),trim(visa_ref),valid_to) then return;end if;raise unique_violation;
 end if;
 if before_row.id is null then insert into global_private.pilgrims(id,order_id,traveler_ref,submitted_by) values(person,item,trim(traveler),auth.uid());end if;
 select coalesce(max(revision),0)+1 into v from global_private.pilgrim_checks where pilgrim=person;
 insert into global_private.pilgrim_checks(id,pilgrim,revision,documents,visa_evidence,visa_until,maker) values(attempt,person,v,trim(doc_ref),trim(visa_ref),valid_to,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),p.operator,'pilgrimage.traveler_submitted',person);
end $$;
create function public.global_pilgrim_check(target uuid,item uuid,record_id uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; c global_private.pilgrim_checks;
begin
 if not global_private.allowed(target,'M24','pilgrim.verify') or (auth.jwt()->>'aal') is distinct from 'aal2'
 or not exists(select from public.service_orders where id=item and org_id=target) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 select x.* into c from global_private.pilgrim_checks x join global_private.pilgrims t on t.id=x.pilgrim where x.id=record_id and t.order_id=item and t.withdrawn_at is null and x.maker<>auth.uid() for update of x;
 if not found then raise insufficient_privilege;end if;
 if choice is null or choice not in('cleared','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation;end if;
 if c.decision is not null then
   if(c.decision,c.reviewer,c.receipt) is not distinct from(choice,auth.uid(),trim(evidence)) then return;end if;raise check_violation;
 end if;
 if choice='cleared' and c.visa_until<p.returns_on then raise check_violation;end if;
 update global_private.pilgrim_checks set decision=choice,reviewer=auth.uid(),receipt=trim(evidence),reviewed_at=clock_timestamp() where id=record_id;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.traveler_'||choice,c.pilgrim);
end $$;
create function public.global_pilgrim_group(target uuid,item uuid,attempt uuid,label text,flight_ref text,hotel_ref text,transfer_ref text,
 duty_contact text,from_day date,to_day date) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; g global_private.pilgrim_groups;
begin
 if not global_private.allowed(target,'M24','group.manage') or not exists(select from public.service_orders where id=item and org_id=target) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 if from_day>p.departs or to_day<p.returns_on then raise check_violation;end if;
 select * into g from global_private.pilgrim_groups where id=attempt;
 if found then
  if(g.package,g.group_ref,g.flight,g.hotel,g.transport,g.support,g.support_from,g.support_to,g.maker) is not distinct from
  (p.id,trim(label),trim(flight_ref),trim(hotel_ref),trim(transfer_ref),trim(duty_contact),from_day,to_day,auth.uid()) then return;end if;raise unique_violation;
 end if;
 insert into global_private.pilgrim_groups(id,package,group_ref,flight,hotel,transport,support,support_from,support_to,maker)
 values(attempt,p.id,trim(label),trim(flight_ref),trim(hotel_ref),trim(transfer_ref),trim(duty_contact),from_day,to_day,auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.group_prepared',attempt);
end $$;
create function public.global_pilgrim_group_decide(target uuid,item uuid,group_item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; g global_private.pilgrim_groups;
begin
 if not global_private.allowed(target,'M24','group.verify') or (auth.jwt()->>'aal') is distinct from 'aal2'
 or not exists(select from public.service_orders where id=item and org_id=target) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 select * into g from global_private.pilgrim_groups where id=group_item and package=p.id and maker<>auth.uid() for update;
 if not found then raise insufficient_privilege;end if;
 if choice is null or choice not in('approved','returned') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation;end if;
 if g.decision is not null then
  if(g.decision,g.examiner,g.proof) is not distinct from(choice,auth.uid(),trim(evidence)) then return;end if;raise check_violation;
 end if;
 update global_private.pilgrim_groups set decision=choice,examiner=auth.uid(),proof=trim(evidence) where id=group_item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.group_'||choice,group_item);
end $$;
create function public.global_pilgrim_allocate(target uuid,item uuid,person uuid,group_item uuid,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; a global_private.pilgrim_allocations;
begin
 if not global_private.allowed(target,'M24','group.manage') or not exists(select from public.service_orders where id=item and org_id=target) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 if not exists(select from global_private.pilgrim_groups where id=group_item and package=p.id and decision='approved')
 or not exists(select from global_private.pilgrims t join global_private.pilgrim_checks c on c.pilgrim=t.id where t.id=person and t.order_id=item and t.withdrawn_at is null and c.decision='cleared' and c.visa_until>=p.returns_on)
 then raise check_violation;end if;
 select * into a from global_private.pilgrim_allocations where pilgrim=person;
 if found then
   if(a.group_id,a.officer,a.proof) is not distinct from(group_item,auth.uid(),trim(evidence)) then return;end if;raise check_violation;
 end if;
 insert into global_private.pilgrim_allocations(pilgrim,group_id,proof,officer) values(person,group_item,trim(evidence),auth.uid());
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'pilgrimage.group_assigned',person);
end $$;
create function public.global_pilgrim_roster(target uuid,item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b global_private.pilgrimage_bookings; p global_private.pilgrimage_packages; mine boolean; verify_doc boolean; grouping boolean; check_group boolean;
begin
 select * into b from global_private.pilgrimage_bookings where order_id=item;
 select * into p from global_private.pilgrimage_packages where id=b.package_id;
 mine:=target is null and b.customer=auth.uid();verify_doc:=global_private.allowed(target,'M24','pilgrim.verify');grouping:=global_private.allowed(target,'M24','group.manage');check_group:=global_private.allowed(target,'M24','group.verify');
 if not global_private.verified() or b.order_id is null or not (coalesce(mine,false) or (coalesce(target=p.operator,false) and (verify_doc or grouping or check_group or global_private.allowed(target,'M24','order.fulfil')))) then raise insufficient_privilege;end if;
 return jsonb_build_object('mine',mine,'grouping',grouping,'visa',p.visa_required,'departs',p.departs,'returns',p.returns_on,'conditions',p.eligibility,
 'open',p.revoked_at is null and p.decision='approved' and p.departs>=current_date and exists(select from public.service_orders where id=item and status='accepted'),
 'travelers',(select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'ref',t.traveler_ref,'withdrawn',t.withdrawal_ref,'group',g.group_ref,'groupId',g.id,
 'cleared',exists(select from global_private.pilgrim_checks c where c.pilgrim=t.id and c.decision='cleared'),'checks',
 (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'revision',c.revision,'documents',case when mine or verify_doc then c.documents end,'visa',case when mine or verify_doc then c.visa_evidence end,
 'until',case when mine or verify_doc then c.visa_until end,'decision',c.decision,'receipt',case when mine or verify_doc then c.receipt end,
 'review',verify_doc and c.maker<>auth.uid() and c.decision is null) order by c.revision),'[]') from global_private.pilgrim_checks c where c.pilgrim=t.id)) order by t.traveler_ref),'[]')
 from global_private.pilgrims t left join global_private.pilgrim_allocations a on a.pilgrim=t.id left join global_private.pilgrim_groups g on g.id=a.group_id where t.order_id=item),
 'groups',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'ref',g.group_ref,'flight',g.flight,'hotel',g.hotel,'transport',g.transport,'support',g.support,
 'starts',g.support_from,'ends',g.support_to,'decision',g.decision,'review',check_group and g.maker<>auth.uid() and g.decision is null) order by g.group_ref),'[]') from global_private.pilgrim_groups g where g.package=p.id and
 (grouping or check_group or exists(select from global_private.pilgrim_allocations a join global_private.pilgrims t on a.pilgrim=t.id where a.group_id=g.id and t.order_id=item))));
end $$;
create function public.global_pilgrim_withdraw(item uuid,person uuid,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare p global_private.pilgrimage_packages; t global_private.pilgrims;
begin
 if not global_private.verified() or not exists(select from global_private.pilgrimage_bookings b where b.order_id=item and b.customer=auth.uid()) then raise insufficient_privilege;end if;
 p:=global_private.pilgrim_open_order(item);
 select * into t from global_private.pilgrims where id=person and order_id=item and submitted_by=auth.uid() for update;
 if not found then raise insufficient_privilege;end if;
 if t.withdrawn_at is not null then
   if t.withdrawal_ref=trim(evidence) then return;end if;raise check_violation;
 end if;
 if evidence is null or length(trim(evidence)) not between 4 and 180 or exists(select from global_private.pilgrim_allocations where pilgrim=person) then raise check_violation;end if;
 update global_private.pilgrims set withdrawn_at=clock_timestamp(),withdrawal_ref=trim(evidence) where id=person;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),p.operator,'pilgrimage.traveler_withdrawn',person);
end $$;
revoke all on function public.global_pilgrim_withdraw(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.global_pilgrim_withdraw(uuid,uuid,text) to authenticated;
create function public.global_pilgrim_work_queue(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',p.title) order by p.departs,o.id),'[]') from public.service_orders o join global_private.pilgrimage_bookings b on b.order_id=o.id
 join global_private.pilgrimage_packages p on p.id=b.package_id where o.org_id=target and o.status in('accepted','delivered') and
 (global_private.allowed(target,'M24','pilgrim.verify') or global_private.allowed(target,'M24','group.manage') or global_private.allowed(target,'M24','group.verify'))
$$;
revoke all on function public.global_pilgrim_submit(uuid,uuid,uuid,text,text,text,date),public.global_pilgrim_check(uuid,uuid,uuid,text,text),
 public.global_pilgrim_group(uuid,uuid,uuid,text,text,text,text,text,date,date),public.global_pilgrim_group_decide(uuid,uuid,uuid,text,text),public.global_pilgrim_allocate(uuid,uuid,uuid,uuid,text),
 public.global_pilgrim_roster(uuid,uuid),public.global_pilgrim_work_queue(uuid) from public,anon,authenticated;
grant execute on function public.global_pilgrim_submit(uuid,uuid,uuid,text,text,text,date),public.global_pilgrim_check(uuid,uuid,uuid,text,text),
 public.global_pilgrim_group(uuid,uuid,uuid,text,text,text,text,text,date,date),public.global_pilgrim_group_decide(uuid,uuid,uuid,text,text),public.global_pilgrim_allocate(uuid,uuid,uuid,uuid,text),
 public.global_pilgrim_roster(uuid,uuid),public.global_pilgrim_work_queue(uuid) to authenticated;
commit;
