begin;

create table global_private.agreement_revisions (
  review_id uuid primary key references global_private.processing_contract_reviews(id),
  terms text not null check(length(terms) between 20 and 6000),
  fingerprint text not null check(length(fingerprint)=64)
);
create table global_private.agreement_signatures (
  review_id uuid references global_private.agreement_revisions not null,
  party uuid not null references public.organizations,
  signer uuid not null references auth.users,
  signed_at timestamptz not null default clock_timestamp(),
  primary key(review_id,party), unique(review_id,signer),
  foreign key(party,signer) references public.memberships
);
alter table global_private.agreement_revisions enable row level security;
alter table global_private.agreement_signatures enable row level security;
revoke all on global_private.agreement_revisions,global_private.agreement_signatures from public,anon,authenticated;

create function public.global_contract_for_signature(attempt uuid,source_id uuid,office_id uuid,agency_id uuid,officer_id uuid,
  starts timestamptz,ends timestamptz,agreement text,licence_proof text,terms text)
returns void language plpgsql security definer set search_path='' as $$
declare digest text; existing text;
begin
  perform public.global_processing_contract_propose(attempt,source_id,office_id,agency_id,officer_id,starts,ends,
    agreement,'In-app signature','In-app signature',licence_proof);
  digest:=encode(sha256(convert_to(jsonb_build_array(attempt,source_id,office_id,agency_id,officer_id,
    extract(epoch from starts),extract(epoch from ends),trim(agreement),trim(licence_proof),trim(terms))::text,'UTF8')),'hex');
  select fingerprint into existing from global_private.agreement_revisions where review_id=attempt;
  if found then
    if existing is distinct from digest then raise unique_violation; end if;
    return;
  end if;
  insert into global_private.agreement_revisions values(attempt,trim(terms),digest);
end $$;

create function public.global_contract_signing_access(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select global_private.allowed(target,'M06','agreement.sign')
$$;
create function public.global_contract_signature_desk(target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if target is null then
    if not coalesce(global_private.executive(),false) then raise insufficient_privilege; end if;
  elsif not public.global_contract_signing_access(target) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'reference',r.agreement_ref,'source',s.display_name,
    'office',o.display_name,'agency',a.display_name,'officer',r.officer,'start',r.valid_from,'end',r.valid_until,
    'licence',r.licence_evidence,'terms',v.terms,'fingerprint',v.fingerprint,'deadline',least(r.proposed_at+interval '1 day',r.valid_until),
    'state',coalesce(r.decision,case when now()>=least(r.proposed_at+interval '1 day',r.valid_until) then 'expired' else 'pending' end),
    'sourceSigned',ss.signed_at,'officeSigned',os.signed_at,
    'maySign',target is not null and r.decision is null and r.maker<>auth.uid()
      and now()<least(r.proposed_at+interval '1 day',r.valid_until)
      and not exists(select from global_private.agreement_signatures x where x.review_id=r.id and (x.party=target or x.signer=auth.uid())))
    order by r.proposed_at desc),'[]') from global_private.agreement_revisions v
    join global_private.processing_contract_reviews r on r.id=v.review_id
    join public.organizations s on s.id=r.source_org join public.organizations o on o.id=r.office_org
    join public.organizations a on a.id=r.agency
    left join global_private.agreement_signatures ss on ss.review_id=r.id and ss.party=r.source_org
    left join global_private.agreement_signatures os on os.review_id=r.id and os.party=r.office_org
    where target is null or target in(r.source_org,r.office_org));
end $$;

create function public.global_contract_sign(target uuid,item uuid,revision text,consent boolean)
returns void language plpgsql security definer set search_path='' as $$
declare r global_private.processing_contract_reviews; v global_private.agreement_revisions; prior uuid;
begin
  if not public.global_contract_signing_access(target) or (auth.jwt()->>'aal') is distinct from 'aal2'
    or consent is distinct from true then raise insufficient_privilege; end if;
  select * into r from global_private.processing_contract_reviews where id=item for update;
  if not found or target not in(r.source_org,r.office_org) or auth.uid()=r.maker then raise insufficient_privilege; end if;
  select * into v from global_private.agreement_revisions where review_id=item;
  if not found or revision is distinct from v.fingerprint then raise insufficient_privilege; end if;
  select signer into prior from global_private.agreement_signatures where review_id=item and party=target;
  if found then
    if prior<>auth.uid() then raise insufficient_privilege; end if;
    return;
  end if;
  if r.decision is not null or clock_timestamp()>=least(r.proposed_at+interval '1 day',r.valid_until)
    or exists(select from global_private.agreement_signatures where review_id=item and signer=auth.uid())
    or not global_private.contract_parties_ready(r.source_org,r.office_org,r.agency,r.officer)
    then raise insufficient_privilege; end if;
  insert into global_private.agreement_signatures(review_id,party,signer) values(item,target,auth.uid());
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'agreement.revision_signed',item);
end $$;

create function global_private.require_contract_signatures() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.decision='approved' and (new.source_evidence='In-app signature' or new.office_evidence='In-app signature') then
    if (select count(*) from global_private.agreement_signatures s
      join public.memberships m on m.org_id=s.party and m.person_id=s.signer and m.active
      join auth.users u on u.id=s.signer and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
      join public.permission_grants g on g.org_id=s.party and g.person_id=s.signer and g.permission='agreement.sign'
        and (g.expires_at is null or g.expires_at>now())
      join public.entitlements e on e.org_id=s.party and e.module='M06' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
      where s.review_id=new.id and s.party in(new.source_org,new.office_org) and s.signer not in(new.maker,new.reviewer))<>2
      then raise insufficient_privilege; end if;
  end if;
  return new;
end $$;
create trigger bilateral_approval before update of decision on global_private.processing_contract_reviews
  for each row execute function global_private.require_contract_signatures();
revoke all on function global_private.require_contract_signatures(),public.global_contract_signing_access(uuid),
  public.global_contract_signature_desk(uuid),public.global_contract_sign(uuid,uuid,text,boolean),
  public.global_contract_for_signature(uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,text,text) from public,anon,authenticated;
grant execute on function public.global_contract_signing_access(uuid),public.global_contract_signature_desk(uuid),
  public.global_contract_sign(uuid,uuid,text,boolean),public.global_contract_for_signature(uuid,uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,text,text) to authenticated;
commit;
