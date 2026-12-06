begin;
create table global_private.campaign_policies (
  id uuid primary key, sponsor uuid not null references public.organizations, code text not null check(code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  revision integer not null check(revision>0), destination uuid not null references public.organizations, channel text not null check(channel in ('phone','web','facebook','whatsapp')),
  mandate text not null check(length(mandate) between 4 and 140), maker uuid not null references auth.users, created_at timestamptz not null default clock_timestamp(),
  unique(sponsor,code,revision)
);
create table global_private.campaign_leads (
  lead_id uuid primary key references public.crm_leads, policy_id uuid not null references global_private.campaign_policies
);
create table global_private.campaign_spend (
  id uuid primary key, policy_id uuid not null references global_private.campaign_policies, sponsor uuid not null references public.organizations,
  currency text not null check(currency ~ '^[A-Z]{3}$'), amount numeric(16,2) not null check(amount>0 and amount::text<>'NaN'),
  proof text not null check(length(proof) between 4 and 140), actor uuid not null references auth.users
);
create unique index campaign_spend_receipt on global_private.campaign_spend(sponsor,lower(proof));
create table global_private.campaign_conversions (
  order_id uuid primary key references global_private.order_invoices, lead_id uuid not null references global_private.campaign_leads,
  actor uuid not null references auth.users, proof text not null check(length(proof) between 4 and 140)
);
alter table global_private.campaign_policies enable row level security;
alter table global_private.campaign_leads enable row level security;
alter table global_private.campaign_spend enable row level security;
alter table global_private.campaign_conversions enable row level security;
revoke all on global_private.campaign_policies,global_private.campaign_leads,global_private.campaign_spend,global_private.campaign_conversions from public,anon,authenticated;

create function public.global_campaign_policy(target uuid,attempt uuid,code_name text,previous integer,destination_id uuid,channel_name text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare v global_private.campaign_policies; code_key text:=upper(trim(code_name));
begin
  if not global_private.can_route_crm(target) or not global_private.can_route_crm(destination_id) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(target::text||code_key,63));
  select * into v from global_private.campaign_policies where id=attempt;
  if found then
    if (v.sponsor,v.code,v.revision,v.destination,v.channel,v.mandate,v.maker) is not distinct from
      (target,code_key,previous+1,destination_id,channel_name,trim(proof),auth.uid()) then return; end if;
    raise unique_violation;
  end if;
  if previous is distinct from (select coalesce(max(revision),0) from global_private.campaign_policies where sponsor=target and code=code_key)
    then raise unique_violation; end if;
  insert into global_private.campaign_policies(id,sponsor,code,revision,destination,channel,mandate,maker)
    values(attempt,target,code_key,previous+1,destination_id,channel_name,trim(proof),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'campaign.policy_published',attempt);
end $$;

create function public.global_campaign_route(target uuid,policy uuid,source_ref text,title text,consent boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare v global_private.campaign_policies; lead public.crm_leads; bound uuid; saved uuid;
begin
  select * into v from global_private.campaign_policies where id=policy and sponsor=target;
  if not found or not global_private.can_route_crm(target) or not global_private.can_route_crm(v.destination) or consent is distinct from true then raise insufficient_privilege; end if;
  if source_ref is null or length(trim(source_ref)) not between 4 and 100 or title is null or length(trim(title)) not between 4 and 140 then raise check_violation; end if;
  perform pg_advisory_xact_lock(3109,1);
  perform pg_advisory_xact_lock(hashtextextended(target::text||v.code,63));
  select l.* into lead from global_private.central_crm_routes r join public.crm_leads l on l.id=r.lead_id where r.channel=v.channel and r.source_reference=trim(source_ref);
  if found then
    select policy_id into bound from global_private.campaign_leads where lead_id=lead.id;
    if bound is distinct from policy or lead.subject<>trim(title) then raise unique_violation; end if;
    return lead.id;
  end if;
  if exists(select from global_private.campaign_policies where sponsor=target and code=v.code and revision>v.revision) then raise check_violation; end if;
  saved:=public.global_crm_intake(v.destination,'campaign-'||gen_random_uuid()::text,trim(title));
  insert into global_private.central_crm_routes(channel,source_reference,lead_id,routed_by) values(v.channel,trim(source_ref),saved,auth.uid());
  insert into global_private.campaign_leads values(saved,policy);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),v.destination,'campaign.lead_routed',saved);
  return saved;
end $$;

create function public.global_campaign_spend(target uuid,policy uuid,attempt uuid,unit text,cost numeric,proof text) returns void
language plpgsql security definer set search_path='' as $$
declare prior global_private.campaign_spend;
begin
  if not global_private.can_route_crm(target) or not global_private.allowed(target,'M20','finance.enter') or not exists(select from global_private.campaign_policies where id=policy and sponsor=target)
    then raise insufficient_privilege; end if;
  if cost<>round(cost,2) then raise check_violation; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,63));
  select * into prior from global_private.campaign_spend where id=attempt;
  if found then
    if (prior.policy_id,prior.currency,prior.amount,prior.proof,prior.actor) is not distinct from (policy,unit,cost,trim(proof),auth.uid()) then return; end if;
    raise unique_violation;
  end if;
  insert into global_private.campaign_spend values(attempt,policy,target,unit,cost,trim(proof),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'campaign.spend_recorded',attempt);
end $$;

create function public.global_campaign_conversion(target uuid,lead uuid,item uuid,proof text) returns void
language plpgsql security definer set search_path='' as $$
declare prior global_private.campaign_conversions;
begin
  if not global_private.can_route_crm(target) or not global_private.allowed(target,'M20','finance.reconcile') then raise insufficient_privilege; end if;
  perform 1 from global_private.campaign_leads c join public.crm_leads l on l.id=c.lead_id
    join global_private.order_invoices i on i.order_id=item and i.org_id=l.org_id join public.service_orders o on o.id=item and o.status='completed'
    where c.lead_id=lead and l.org_id=target and l.status in ('qualified','closed') and l.created_at<=i.issued_at for update of i;
  if not found then raise insufficient_privilege; end if;
  select * into prior from global_private.campaign_conversions where order_id=item;
  if found then
    if (prior.lead_id,prior.actor,prior.proof) is not distinct from (lead,auth.uid(),trim(proof)) then return; end if;
    raise unique_violation;
  end if;
  insert into global_private.campaign_conversions values(item,lead,auth.uid(),trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'campaign.conversion_matched',item);
end $$;

create function public.global_campaign_access(target uuid) returns boolean language sql stable security definer set search_path='' as $$
  select global_private.can_route_crm(target)
$$;
revoke all on function public.global_campaign_access(uuid) from public,anon;
grant execute on function public.global_campaign_access(uuid) to authenticated;
create function public.global_campaign_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not global_private.can_route_crm(target) then raise insufficient_privilege; end if;
  return jsonb_build_object('destinations',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',display_name) order by display_name),'[]') from public.organizations where global_private.can_route_crm(id)),
    'spend',global_private.allowed(target,'M20','finance.enter'),'convert',global_private.allowed(target,'M20','finance.reconcile'),
    'policies',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'version',p.revision,'destination',o.display_name,'channel',p.channel,'mandate',p.mandate,
      'current',not exists(select from global_private.campaign_policies q where q.sponsor=p.sponsor and q.code=p.code and q.revision>p.revision),
      'route',global_private.can_route_crm(p.destination),'leads',(select count(*) from global_private.campaign_leads where policy_id=p.id),
      'metrics',case when public.global_finance_access(target) and public.global_finance_access(p.destination) then (select coalesce(jsonb_agg(jsonb_build_object('currency',k.unit,'spend',k.spend::text,'conversions',k.orders,'revenue',k.sales::text,
        'supplier',k.payable::text,'roi',case when k.spend>0 then round((k.sales-k.payable-k.spend)*100/k.spend,2)::text end) order by k.unit),'[]')
        from (select unit,sum(cost) spend,sum(orders) orders,sum(sales) sales,sum(payable) payable from (
          select currency unit,amount cost,0 orders,0 sales,0 payable from global_private.campaign_spend where policy_id=p.id
          union all select i.currency,0,1,i.customer_total,i.supplier_due from global_private.campaign_conversions c join global_private.campaign_leads l on l.lead_id=c.lead_id
            join global_private.order_invoices i on i.order_id=c.order_id where l.policy_id=p.id) amounts group by unit) k) else '[]'::jsonb end)
      order by p.code,p.revision desc),'[]') from global_private.campaign_policies p join public.organizations o on o.id=p.destination where p.sponsor=target),
    'leads',case when global_private.allowed(target,'M20','finance.reconcile') then (select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'title',l.subject,'code',p.code,'revision',p.revision)),'[]')
      from public.crm_leads l join global_private.campaign_leads c on c.lead_id=l.id join global_private.campaign_policies p on p.id=c.policy_id
      where l.org_id=target and l.status in('qualified','closed')) else '[]'::jsonb end,
    'invoices',case when global_private.allowed(target,'M20','finance.reconcile') then (select coalesce(jsonb_agg(jsonb_build_object('id',i.order_id,'label',i.invoice_ref)),'[]')
      from global_private.order_invoices i where i.org_id=target and not exists(select from global_private.campaign_conversions c where c.order_id=i.order_id)) else '[]'::jsonb end);
end $$;
revoke all on function public.global_campaign_policy(uuid,uuid,text,integer,uuid,text,text),public.global_campaign_route(uuid,uuid,text,text,boolean),
  public.global_campaign_spend(uuid,uuid,uuid,text,numeric,text),public.global_campaign_conversion(uuid,uuid,uuid,text),public.global_campaign_desk(uuid) from public,anon,authenticated;
grant execute on function public.global_campaign_policy(uuid,uuid,text,integer,uuid,text,text),public.global_campaign_route(uuid,uuid,text,text,boolean),
  public.global_campaign_spend(uuid,uuid,uuid,text,numeric,text),public.global_campaign_conversion(uuid,uuid,uuid,text),public.global_campaign_desk(uuid) to authenticated;
commit;
