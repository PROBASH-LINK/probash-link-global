begin;
create function public.global_retained_access(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
  with rights as (
    select coalesce(global_private.executive(),false) as executive,
      coalesce(global_private.subscription_requester(target),false) as contracts,
      coalesce(bool_or(g.permission='finance.reconcile'),false) as journals,
      coalesce(bool_or(g.permission='records.export'),false) as export_grant
    from public.memberships m join public.permission_grants g using(org_id,person_id)
    where m.org_id=target and m.person_id=auth.uid() and m.active and global_private.verified()
      and (g.expires_at is null or g.expires_at>now())
  ), tenant as (select exists(select from public.organizations where id=target and active) as active)
  select jsonb_build_object('contracts',active and (executive or contracts),'journals',active and (executive or journals),
    'export',active and coalesce(auth.jwt()->>'aal'='aal2',false) and (executive or (export_grant and (contracts or journals))))
    from rights,tenant
$$;
create function public.global_retained_records(target uuid,category text,first_row integer,item uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare access jsonb:=public.global_retained_access(target);
begin
  if category is null or category not in ('contracts','journals') or (access->>category)::boolean is not true then raise insufficient_privilege; end if;
  if first_row is null or first_row<0 then raise check_violation; end if;
  if category='contracts' then
    return coalesce((select jsonb_agg(to_jsonb(record) order by record.start_at desc,record.id) from (
      select r.id,r.start_at,r.end_at,o.label,o.version,o.period,o.currency,o.amount::text,o.modules,r.agreement_ref,r.decision_ref,
        case when r.end_at<=now() then 'expired' when r.start_at>now() then 'scheduled' else 'active' end as state
      from global_private.subscription_requests r join global_private.subscription_offers o on o.id=r.offer
      where r.org_id=target and r.state='active' and (item is null or r.id=item) order by r.start_at desc,r.id limit 26 offset first_row
    ) record),'[]');
  end if;
  return coalesce((select jsonb_agg(to_jsonb(record) order by record.posted_at desc,record.id) from (
    select j.entry_id as id,j.posted_at,j.book,j.currency,j.amount::text,j.debit,j.credit,e.reference,e.policy_version,e.reconciled_at,
      (e.reversal_of is not null) as reversal
    from global_private.posted_journals j join public.finance_entries e on (e.org_id,e.id)=(j.org_id,j.entry_id)
    where j.org_id=target and (item is null or j.entry_id=item) order by j.posted_at desc,j.entry_id limit 26 offset first_row
  ) record),'[]');
end $$;
create function public.global_retained_export(target uuid,category text,item uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare records jsonb;
begin
  if item is null or (public.global_retained_access(target)->>'export')::boolean is not true then raise insufficient_privilege; end if;
  records:=public.global_retained_records(target,category,0,item);
  if jsonb_array_length(records)<>1 then raise insufficient_privilege; end if;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'records.export_'||category,item);
  return jsonb_build_object('organization',target,'category',category,'exported_at',now(),'record',records->0);
end $$;
revoke all on function public.global_retained_access(uuid),public.global_retained_records(uuid,text,integer,uuid),public.global_retained_export(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.global_retained_access(uuid),public.global_retained_records(uuid,text,integer,uuid),public.global_retained_export(uuid,text,uuid) to authenticated;
commit;
