begin;
create table global_private.employer_demands (
 opportunity uuid primary key, org_id uuid not null, maker uuid not null references auth.users, employer text not null check(length(employer) between 2 and 140),
 employer_ref text not null check(length(employer_ref) between 4 and 180), workflow uuid not null references public.country_workflows,
 stages jsonb not null, seats integer not null check(seats between 1 and 100000),
 reviewer uuid references auth.users, decision text check(decision in('publish','decline')), proof text check(length(proof) between 4 and 180),
 foreign key(org_id,opportunity) references public.opportunities(org_id,id),check(maker<>reviewer)
);
alter table global_private.employer_demands enable row level security;
revoke all on global_private.employer_demands from public,anon,authenticated;
create function global_private.demand_stages(flow uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_agg(jsonb_build_array(position,code,label,domain) order by position) from public.country_stages where workflow_id=flow
 having count(*) filter(where code in('employment_verified','contract_verified','financial_reconciliation'))=3
$$;
create function public.global_demand_request(target uuid,attempt uuid,employer_name text,letter text,flow uuid,quantity integer,
 position_name text,city text,description text,closes date) returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.employer_demands; snapshot jsonb; o public.opportunities;
begin
 if not global_private.allowed(target,'M10','demand.manage') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,82));
 select * into prior from global_private.employer_demands where opportunity=attempt;
 if found then
  select * into strict o from public.opportunities where id=attempt;
  if (prior.org_id,prior.maker,prior.employer,prior.employer_ref,prior.workflow,prior.seats,o.title,o.location,o.summary,o.closes_at)
  is not distinct from(target,auth.uid(),trim(employer_name),trim(letter),flow,quantity,trim(position_name),trim(city),trim(description),closes::timestamp at time zone 'UTC') then return; end if;
  raise unique_violation;
 end if;
 if closes is null or closes<=current_date or not isfinite(closes) or length(trim(position_name)) not between 3 and 140
 or length(trim(city)) not between 2 and 140 or length(trim(description)) not between 20 and 3000 then raise check_violation; end if;
 perform 1 from public.country_workflows where id=flow and approved for share;
 snapshot:=global_private.demand_stages(flow);
 if not found or snapshot is null then raise check_violation; end if;
 insert into public.opportunities(id,org_id,kind,title,location,summary,published,closes_at)
 values(attempt,target,'jobs',trim(position_name),trim(city),trim(description),false,closes::timestamp at time zone 'UTC');
 insert into global_private.employer_demands(opportunity,org_id,maker,employer,employer_ref,workflow,stages,seats)
 values(attempt,target,auth.uid(),trim(employer_name),trim(letter),flow,snapshot,quantity);
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'demand.submitted',attempt);
end $$;
create function public.global_demand_decide(target uuid,item uuid,choice text,evidence text) returns void language plpgsql security definer set search_path='' as $$
declare d global_private.employer_demands; w public.country_workflows;
begin
 if not global_private.allowed(target,'M10','demand.verify') or (auth.jwt()->>'aal') is distinct from 'aal2' then raise insufficient_privilege; end if;
 select * into d from global_private.employer_demands where opportunity=item and org_id=target and maker<>auth.uid() for update;
 if not found then raise insufficient_privilege; end if;
 if choice is null or choice not in('publish','decline') or evidence is null or length(trim(evidence)) not between 4 and 180 then raise check_violation; end if;
 if d.decision is not null then
  if (d.decision,d.reviewer,d.proof) is not distinct from(choice,auth.uid(),trim(evidence)) then return; end if;raise check_violation;
 end if;
 if choice='publish' then
  select * into w from public.country_workflows where id=d.workflow and approved for share;
  if not found or global_private.demand_stages(d.workflow) is distinct from d.stages then raise check_violation; end if;
  if w.country='SA' and not exists(select from global_private.saudi_activation_rules r where r.opportunity=item and r.org_id=target and r.workflow=d.workflow and global_private.activation_ready(r)) then raise check_violation; end if;
  update public.opportunities set published=true where id=item and org_id=target and closes_at>now();
  if not found then raise check_violation; end if;
 end if;
 update global_private.employer_demands set reviewer=auth.uid(),decision=choice,proof=trim(evidence) where opportunity=item;
 insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'demand.'||choice,item);
end $$;
create function global_private.demand_application_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare d global_private.employer_demands;
begin
 select * into d from global_private.employer_demands where opportunity=new.opportunity_id for share;
 if found and (d.org_id<>new.org_id or d.decision is distinct from 'publish' or not exists(select from public.country_workflows where id=d.workflow and approved)
 or global_private.demand_stages(d.workflow) is distinct from d.stages) then raise check_violation;end if;
 return new;
end $$;
create trigger demand_application_guard before insert on public.applications for each row execute function global_private.demand_application_guard();
create function global_private.demand_case_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare d global_private.employer_demands;
begin
 select x.* into d from global_private.employer_demands x join public.applications a on a.opportunity_id=x.opportunity where a.id=new.application_id for update of x;
 if found and (d.org_id<>new.owner_org or d.decision is distinct from 'publish' or d.workflow<>new.workflow_id or (exists(select from public.country_workflows where id=d.workflow and country='SA') and not global_private.qualified_activation(new.application_id,d.workflow)) or global_private.demand_stages(d.workflow) is distinct from d.stages
 or (select count(*) from public.employment_cases c join public.applications a on a.id=c.application_id where a.opportunity_id=d.opportunity and c.id<>new.id)>=d.seats)
 then raise check_violation;end if;
 return new;
end $$;
create trigger demand_case_guard before insert or update of application_id,workflow_id on public.employment_cases for each row execute function global_private.demand_case_guard();
create function global_private.demand_case_stage_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.employment_cases c join public.applications a on a.id=c.application_id join global_private.employer_demands d on d.opportunity=a.opportunity_id
 where c.id=new.case_id and not exists(select from jsonb_array_elements(d.stages) s(stage) where s.stage=jsonb_build_array(new.position,new.code,new.label,new.domain))) then raise check_violation;end if;
 return new;
end $$;
create trigger demand_case_stage_guard before insert or update of position,code,label,domain,case_id on public.case_stages for each row execute function global_private.demand_case_stage_guard();
create function public.global_demand_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select global_private.allowed(target,'M10','demand.manage') or global_private.allowed(target,'M10','demand.verify')
$$;
create function public.global_demand_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.global_demand_access(target) then raise insufficient_privilege;end if;
 return jsonb_build_object('manage',global_private.allowed(target,'M10','demand.manage'),
 'flows',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'country',country,'version',version) order by country,version),'[]') from public.country_workflows where approved and global_private.demand_stages(id) is not null),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'title',o.title,'employer',d.employer,'letter',d.employer_ref,'seats',d.seats,'city',o.location,
 'flow',trim(w.country)||' · '||w.version,'stages',d.stages,'decision',d.decision,'review',d.decision is null and d.maker<>auth.uid() and global_private.allowed(target,'M10','demand.verify'))
 order by o.closes_at desc,o.id),'[]') from global_private.employer_demands d join public.opportunities o on o.id=d.opportunity join public.country_workflows w on w.id=d.workflow where d.org_id=target));
end $$;
revoke all on function global_private.demand_stages(uuid),global_private.demand_application_guard(),global_private.demand_case_guard(),global_private.demand_case_stage_guard() from public,anon,authenticated;
revoke all on function public.global_demand_request(uuid,uuid,text,text,uuid,integer,text,text,text,date),public.global_demand_decide(uuid,uuid,text,text),public.global_demand_access(uuid),public.global_demand_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_demand_request(uuid,uuid,text,text,uuid,integer,text,text,text,date),public.global_demand_decide(uuid,uuid,text,text),public.global_demand_access(uuid),public.global_demand_desk(uuid) to authenticated;
commit;
