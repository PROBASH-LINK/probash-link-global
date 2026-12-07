begin;
create function global_private.report_operating_metrics() returns trigger language plpgsql security definer set search_path='' as $$
declare lo timestamptz:=new.first_day::timestamp at time zone 'UTC';
 hi timestamptz:=least((new.last_day+1)::timestamp at time zone 'UTC',clock_timestamp());
 additions jsonb; spend jsonb; money_na jsonb:=jsonb_build_object('id','spend','value',null,'unit','currency');
begin
 with cohort as (
  select l.id from public.crm_leads l join global_private.campaign_leads c on c.lead_id=l.id
  where l.org_id=new.org_id and l.created_at>=lo and l.created_at<hi
 ), converted as (
  select distinct c.id from cohort c join global_private.campaign_conversions m on m.lead_id=c.id
  where exists(select from public.activity_log a where a.org_id=new.org_id and a.resource=m.order_id and a.event='campaign.conversion_matched' and a.recorded_at<hi)
 ), measured as (
  select w.direction,w.threshold,r.actual from global_private.employee_work w join global_private.employee_work_results r on r.work_id=w.id
  where w.org_id=new.org_id and w.kind='measure' and r.decision='accepted' and r.reviewed_at>=lo and r.reviewed_at<hi
 ), kpi(id,value,unit) as (
  values
   ('campaign_leads',(select count(*) from cohort)::numeric,'leads'),
   ('conversion',(select round(100.0*(select count(*) from converted)/nullif(count(*),0),2) from cohort),'%'),
   ('attendance',(select round(sum(extract(epoch from least(t.ends,hi)-greatest(t.starts,lo)))/3600,2)
     from global_private.effective_timesheets t where t.org_id=new.org_id and t.ends is not null and t.starts<hi and t.ends>lo),'hours'),
   ('assessments',(select count(*) from measured)::numeric,'reviewed'),
   ('performance',(select round(100.0*count(*) filter(where (direction='minimum' and actual>=threshold) or (direction='maximum' and actual<=threshold))/nullif(count(*),0),2) from measured),'%'),
   ('certificates',(select count(*) from global_private.training_certificates t where t.org_id=new.org_id and t.issued_at>=lo and t.issued_at<hi)::numeric,'certificates'),
   ('case_opened',(select count(distinct resource) from public.activity_log a where a.org_id=new.org_id and a.event='case.opened' and a.recorded_at>=lo and a.recorded_at<hi)::numeric,'cases'),
   ('stage_late',(select count(*) from public.case_stages s where s.owner_org=new.org_id and s.due_at>=lo and s.due_at<hi and (s.verified_at is null or s.verified_at>s.due_at))::numeric,'stages'),
   ('demand_positions',(select coalesce(sum(d.seats),0) from global_private.employer_demands d where d.org_id=new.org_id and d.decision='publish' and exists(select from public.activity_log a
    where a.org_id=new.org_id and a.resource=d.opportunity and a.event='demand.publish' and a.recorded_at>=lo and a.recorded_at<hi))::numeric,'positions')
 ) select jsonb_agg(jsonb_build_object('id',id,'value',value::text,'unit',unit) order by id) into additions from kpi;
 select jsonb_agg(jsonb_build_object('id','spend','value',x.total::text,'unit',x.currency) order by x.currency) into spend from (
  select p.currency,sum(p.amount) total from global_private.campaign_spend p where p.sponsor=new.org_id and exists(select from public.activity_log a
   where a.org_id=new.org_id and a.event='campaign.spend_recorded' and a.resource=p.id and a.recorded_at>=lo and a.recorded_at<hi) group by p.currency)x;
 new.metrics:=new.metrics||jsonb_build_object('operating',additions||coalesce(spend,jsonb_build_array(money_na)));
 return new;
end $$;
create trigger report_operating_metrics before insert on global_private.executive_reports for each row execute function global_private.report_operating_metrics();
revoke all on function global_private.report_operating_metrics() from public,anon,authenticated;
commit;
