begin;
create table global_private.processing_contract_reviews (
  id uuid primary key, source_org uuid not null references public.organizations, office_org uuid not null references public.organizations,
  agency uuid not null references public.organizations, officer uuid not null, valid_from timestamptz not null, valid_until timestamptz not null,
  agreement_ref text not null check(length(trim(agreement_ref)) between 4 and 140),
  source_evidence text not null check(length(trim(source_evidence)) between 4 and 140),
  office_evidence text not null check(length(trim(office_evidence)) between 4 and 140),
  licence_evidence text not null check(length(trim(licence_evidence)) between 4 and 140),
  maker uuid not null references auth.users, proposed_at timestamptz not null default clock_timestamp(),
  decision text check(decision in ('approved','declined')), reviewer uuid references auth.users, decided_at timestamptz,
  decision_ref text check(length(trim(decision_ref)) between 4 and 140), agreement_id uuid unique references public.processing_agreements,
  foreign key(office_org,officer) references public.memberships(org_id,person_id),
  check(source_org<>office_org and valid_from<valid_until and isfinite(valid_from) and isfinite(valid_until)),
  check(maker<>officer and reviewer<>maker and reviewer<>officer),
  check((decision is null)=(reviewer is null) and (decision is null)=(decided_at is null) and (decision is null)=(decision_ref is null)),
  check((agreement_id is not null)=(decision is not distinct from 'approved'))
);
create unique index processing_signed_agreement_version on global_private.processing_contract_reviews
  (source_org,office_org,lower(agreement_ref)) where decision='approved';
alter table global_private.processing_contract_reviews enable row level security;
revoke all on global_private.processing_contract_reviews from public,anon,authenticated;

create function global_private.contract_parties_ready(source_id uuid,office_id uuid,agency_id uuid,officer_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select source_id<>office_id
    and not exists(select from unnest(array[source_id,office_id,agency_id]) required(party) where not exists(
      select from public.organizations o join public.organization_registrations r on r.org_id=o.id and r.status='verified'
        where o.id=required.party and o.active))
    and exists(select from public.memberships m join auth.users u on u.id=m.person_id
      join public.permission_grants g using(org_id,person_id) join public.entitlements e using(org_id)
      where m.active and m.org_id=office_id and m.person_id=officer_id and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until<=now()) and g.permission='processing.receive' and (g.expires_at is null or g.expires_at>now())
        and e.module='M14' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now()))
$$;
create function public.global_processing_contract_propose(attempt uuid, source_id uuid,office_id uuid,agency_id uuid,officer_id uuid,
  starts timestamptz,ends timestamptz,agreement text,source_proof text,office_proof text,licence_proof text)
returns void language plpgsql security definer set search_path='' as $$
declare prior global_private.processing_contract_reviews;
begin
  if not coalesce(global_private.executive(),false) or officer_id=auth.uid() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(attempt::text,47));
  select * into prior from global_private.processing_contract_reviews where id=attempt;
  if found then
    if (prior.maker,prior.source_org,prior.office_org,prior.agency,prior.officer,prior.valid_from,prior.valid_until,
      prior.agreement_ref,prior.source_evidence,prior.office_evidence,prior.licence_evidence)
      is distinct from (auth.uid(),source_id,office_id,agency_id,officer_id,starts,ends,trim(agreement),trim(source_proof),trim(office_proof),trim(licence_proof))
      then raise exception 'Contract revision changed' using errcode='23505'; end if; return;
  end if;
  if ends<=now() or not coalesce(global_private.contract_parties_ready(source_id,office_id,agency_id,officer_id),false) then raise insufficient_privilege; end if;
  insert into global_private.processing_contract_reviews(id,source_org,office_org,agency,officer,valid_from,valid_until,agreement_ref,
    source_evidence,office_evidence,licence_evidence,maker)
  values(attempt,source_id,office_id,agency_id,officer_id,starts,ends,trim(agreement),trim(source_proof),trim(office_proof),trim(licence_proof),auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),source_id,'processing.contract_proposed',attempt);
end $$;
create function public.global_processing_contract_decide(item uuid, choice text, proof text)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.processing_contract_reviews; saved uuid;
begin
  if not coalesce(global_private.executive(),false) or choice is null or choice not in ('approved','declined')
    or proof is null or length(trim(proof)) not between 4 and 140 then raise insufficient_privilege; end if;
  select * into r from global_private.processing_contract_reviews where id=item for update;
  if not found or auth.uid() in (r.maker,r.officer) then raise insufficient_privilege; end if;
  if r.decision is not null then
    if r.reviewer=auth.uid() and r.decision=choice and r.decision_ref=trim(proof) then return; end if; raise insufficient_privilege;
  end if;
  if clock_timestamp()>=r.proposed_at+interval '1 day' then raise insufficient_privilege; end if;
  if choice='approved' then
    if not exists(select from public.executive_assignments e join auth.users u on u.id=e.person_id where e.person_id=r.maker
      and e.active and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))
      or r.valid_until<=now() or not global_private.contract_parties_ready(r.source_org,r.office_org,r.agency,r.officer)
      then raise insufficient_privilege; end if;
    insert into public.processing_agreements(source_org,processing_org,licensed_agency,designated_officer,valid_from,valid_until,approved)
      values(r.source_org,r.office_org,r.agency,r.officer,r.valid_from,r.valid_until,true) returning id into saved;
  end if;
  update global_private.processing_contract_reviews set decision=choice,reviewer=auth.uid(),decision_ref=trim(proof),
    decided_at=clock_timestamp(),agreement_id=saved where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),r.source_org,'processing.contract_'||choice,item);
end $$;

create function public.global_processing_contract_desk() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  return jsonb_build_object('parties',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.display_name) order by o.display_name),'[]')
    from public.organizations o join public.organization_registrations r on r.org_id=o.id and r.status='verified' where o.active),
    'officers',(select coalesce(jsonb_agg(jsonb_build_object('id',m.person_id,'office',m.org_id,'name',coalesce(nullif(m.designation,''),'Processing officer'),
      'organization',o.display_name) order by o.display_name,m.person_id),'[]') from public.memberships m join public.organizations o on o.id=m.org_id
      join public.organization_registrations r on r.org_id=o.id and r.status='verified'
      where o.active and m.active and m.person_id<>auth.uid() and exists(select from public.permission_grants g join public.entitlements e using(org_id)
        join auth.users u on u.id=g.person_id where g.org_id=m.org_id and g.person_id=m.person_id and g.permission='processing.receive'
          and (g.expires_at is null or g.expires_at>now()) and e.module='M14' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
          and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now()))),
    'reviews',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'source',s.display_name,'office',o.display_name,'agency',a.display_name,
      'officer',r.officer,'start',r.valid_from,'end',r.valid_until,'agreement',r.agreement_ref,'sourceProof',r.source_evidence,
      'officeProof',r.office_evidence,'licenceProof',r.licence_evidence,'decisionRef',r.decision_ref,
      'state',coalesce(r.decision,case when now()>=r.proposed_at+interval '1 day' then 'expired' else 'pending' end),
      'decide',r.decision is null and now()<r.proposed_at+interval '1 day' and auth.uid() not in (r.maker,r.officer)) order by r.proposed_at desc),'[]')
      from global_private.processing_contract_reviews r join public.organizations s on s.id=r.source_org
      join public.organizations o on o.id=r.office_org join public.organizations a on a.id=r.agency));
end $$;
revoke all on function global_private.contract_parties_ready(uuid,uuid,uuid,uuid),public.global_processing_contract_desk(),
  public.global_processing_contract_decide(uuid,text,text),
  public.global_processing_contract_propose(uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,text,text,text) from public,anon,authenticated;
grant execute on function public.global_processing_contract_desk(),public.global_processing_contract_decide(uuid,text,text),
  public.global_processing_contract_propose(uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,text,text,text) to authenticated;
commit;
