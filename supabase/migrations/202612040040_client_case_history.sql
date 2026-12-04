begin;

-- Read the existing case records through the applicant's verified Auth identity.
create function public.global_my_case_history(item uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with owned as (
    select c.id, c.owner_org, c.status, c.closed_at, a.id as application, a.created_at, o.title
    from public.employment_cases c
    join public.applications a on a.id=c.application_id and a.org_id=c.owner_org
    join public.opportunities o on o.id=a.opportunity_id and o.org_id=a.org_id
    where c.id=item and a.applicant_id=auth.uid() and global_private.verified()
  ), fees as (
    select s.label, e.id, e.org_id, e.currency, e.amount, e.entered_at, e.posted_at, e.reconciled_at
    from owned c join global_private.case_stage_receipts r on r.case_id=c.id
    join public.case_stages s on (s.case_id,s.position)=(r.case_id,r.position)
    join public.finance_entries e on e.id=r.entry_id and e.org_id=c.owner_org and e.book='recruitment'
  ), ledger as (
    select label,currency,amount,entered_at,posted_at,reconciled_at from fees
    union all
    select f.label,v.currency,v.amount,v.entered_at,v.posted_at,v.reconciled_at
    from fees f join public.finance_entries v on (v.org_id,v.reversal_of)=(f.org_id,f.id)
  ), flights as (
    select l.* from owned c join global_private.flight_legs l on l.case_id=c.id
  ), events(at,kind,detail) as (
    select created_at,'Application submitted',title from owned
    union all
    select v.at,v.kind,s.label from owned c join public.case_stages s on s.case_id=c.id
    cross join lateral (values (s.recorded_at,'Stage recorded'),(s.verified_at,'Stage verified')) v(at,kind)
    union all
    select v.at,case when l.amount<0 then 'Reversal ' else 'Payment ' end || v.state,
      concat(l.label,' · ',l.currency,' ',l.amount)
    from ledger l cross join lateral (values (l.entered_at,'entered'),(l.posted_at,'posted'),
      (l.reconciled_at,'reconciled')) v(at,state)
    union all
    select h.recorded_at,'Passport processing',concat(o.display_name,' · ',replace(h.to_status,'_',' '))
    from owned c join public.processing_cases p on p.application_id=c.application
    join public.processing_agreements a on a.id=p.agreement_id and a.source_org=c.owner_org
    join public.organizations o on o.id=a.processing_org
    join public.custody_history h on h.case_id=p.id
    union all
    select v.at,v.kind,concat(l.flight,' · ',l.origin,' → ',l.destination) from flights l
    cross join lateral (values (l.departed_on,'Departure recorded'),(l.received_on,'Airport receiving recorded')) v(at,kind)
    union all
    select d.created_at,'Complaint submitted',null from owned c join public.case_disputes d
      on d.case_id=c.id and d.raised_by=auth.uid()
    union all
    select v.at,v.kind,replace(r.milestone,'_',' ') from owned c join global_private.post_arrival_reports r
      on r.case_id=c.id and r.reporter=auth.uid()
    cross join lateral (values (r.reported_at,'Arrival report submitted'),(r.reviewed_at,'Arrival report '||r.decision)) v(at,kind)
    union all
    select h.created_at,'Employment review',replace(h.operation,'_',' ') from owned c
    join global_private.employment_review_history h on h.case_id=c.id
    union all
    select closed_at,'Case closed',replace(status,'_',' ') from owned
  )
  select jsonb_build_object('title',title,'events',coalesce((
    select jsonb_agg(jsonb_build_object('at',at,'label',kind,'detail',detail) order by at,kind,detail)
    from events where at is not null
  ),'[]'::jsonb),'flights',coalesce((
    select jsonb_agg(jsonb_build_object('number',flight,'origin',origin,'destination',destination,
      'departure',depart_at,'arrival',arrive_at,'state',state) order by depart_at,id) from flights
  ),'[]'::jsonb)) from owned
$$;
revoke all on function public.global_my_case_history(uuid) from public,anon,authenticated;
grant execute on function public.global_my_case_history(uuid) to authenticated;
commit;
