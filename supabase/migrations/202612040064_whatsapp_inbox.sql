begin;
create table global_private.whatsapp_channels (
  phone_id text primary key check(phone_id ~ '^[0-9]{4,32}$'), account_id text not null check(account_id ~ '^[0-9]{4,32}$'),
  org_id uuid not null references public.organizations, integration_actor uuid not null references auth.users,
  capability_digest bytea not null unique check(octet_length(capability_digest)=32), active boolean not null default false,
  foreign key(org_id,integration_actor) references public.memberships
);
create table global_private.crm_conversations (
  id uuid primary key default gen_random_uuid(), phone_id text not null references global_private.whatsapp_channels,
  contact text not null check(contact ~ '^[0-9]{4,20}$'), lead_id uuid not null unique references public.crm_leads,
  opted_in boolean not null default false, staff_control boolean not null default false, unique(phone_id,contact)
);
create table global_private.crm_inbound_messages (
  conversation uuid not null references global_private.crm_conversations, phone_id text not null references global_private.whatsapp_channels,
  provider_id text not null check(length(provider_id) between 1 and 200), kind text not null check(length(kind) between 1 and 50),
  body text not null check(length(body)<=5000), sent_at timestamptz not null, primary key(phone_id,provider_id)
);
alter table global_private.whatsapp_channels enable row level security;
alter table global_private.crm_conversations enable row level security;
alter table global_private.crm_inbound_messages enable row level security;
revoke all on global_private.whatsapp_channels,global_private.crm_conversations,global_private.crm_inbound_messages from public,anon,authenticated;

create function global_private.whatsapp_channel(phone text,account text,capability text) returns global_private.whatsapp_channels
language plpgsql stable security definer set search_path='' as $$
declare ch global_private.whatsapp_channels;
begin
  if capability is null or length(capability) not between 43 and 128 then raise insufficient_privilege; end if;
  select c.* into ch from global_private.whatsapp_channels c join public.organizations o on o.id=c.org_id and o.active
    join public.memberships m on m.org_id=c.org_id and m.person_id=c.integration_actor and m.active
    join auth.users u on u.id=c.integration_actor and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
    join public.permission_grants p on p.org_id=c.org_id and p.person_id=c.integration_actor and p.permission='crm.webhook' and (p.expires_at is null or p.expires_at>now())
    join public.entitlements e on e.org_id=c.org_id and e.module='M09' and e.starts_at<=now() and (e.ends_at is null or e.ends_at>now())
    where c.phone_id=phone and c.account_id=account and c.active and c.capability_digest=sha256(convert_to(capability,'UTF8'));
  if not found then raise insufficient_privilege; end if;
  return ch;
end $$;
revoke all on function global_private.whatsapp_channel(text,text,text) from public,anon,authenticated;

create function public.global_whatsapp_inbound(phone text,account text,capability text,events jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare ch global_private.whatsapp_channels; msg jsonb; msg_id text; contact_id text; worker uuid; lead uuid; c global_private.crm_conversations;
begin
  ch:=global_private.whatsapp_channel(phone,account,capability);
  if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) not between 1 and 1000 then raise check_violation; end if;
  perform pg_advisory_xact_lock(hashtextextended(ch.org_id::text,9));
  for msg in select value from jsonb_array_elements(events) loop
    msg_id:=msg->>'id'; contact_id:=msg->>'contact';
    if coalesce(contact_id,'') !~ '^[0-9]{4,20}$' or length(coalesce(msg_id,'')) not between 1 and 200
      or coalesce(msg->>'timestamp','') !~ '^[0-9]{1,11}$' then raise check_violation; end if;
    if exists(select from global_private.crm_inbound_messages m where m.phone_id=phone and m.provider_id=msg_id) then continue; end if;
    select * into c from global_private.crm_conversations where phone_id=phone and contact=contact_id for update;
    if not found then
      worker:=global_private.next_crm_worker(ch.org_id);
      insert into public.crm_leads(org_id,inquiry_ref,subject,assignee,created_by)
        values(ch.org_id,'wa-'||gen_random_uuid()::text,'WhatsApp enquiry',worker,ch.integration_actor) returning id into lead;
      insert into global_private.crm_conversations(phone_id,contact,lead_id) values(phone,contact_id,lead) returning * into c;
      insert into public.activity_log(actor,org_id,event,resource) values(ch.integration_actor,ch.org_id,'crm.whatsapp_received',lead);
    end if;
    insert into global_private.crm_inbound_messages(conversation,phone_id,provider_id,kind,body,sent_at)
      values(c.id,phone,msg_id,msg->>'kind',coalesce(msg->>'body',''),to_timestamp((msg->>'timestamp')::bigint));
    if lower(trim(msg->>'body')) in('stop','unsubscribe','বন্ধ') then
      update global_private.crm_conversations set opted_in=false where id=c.id;
      insert into public.activity_log(actor,org_id,event,resource) values(ch.integration_actor,ch.org_id,'crm.contact_opted_out',c.id);
    end if;
  end loop;
end $$;
revoke all on function public.global_whatsapp_inbound(text,text,text,jsonb) from public,authenticated,anon;
grant execute on function public.global_whatsapp_inbound(text,text,text,jsonb) to anon;

create function public.global_conversations(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=global_private.allowed(target,'M09','crm.intake'); worker boolean:=global_private.allowed(target,'M09','crm.assigned');
begin
  if not(manager or worker) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'lead',l.id,'reference',l.inquiry_ref,
    'mine',l.assignee=auth.uid(),'contact','…'||right(c.contact,4),'optedIn',c.opted_in,'staffControl',c.staff_control,
    'messages',(select coalesce(jsonb_agg(jsonb_build_object('id',h.provider_id,'kind',h.kind,'body',h.body,'sentAt',h.sent_at) order by h.sent_at,h.provider_id),'[]')
      from (select m.provider_id,m.kind,m.body,m.sent_at from global_private.crm_inbound_messages m where m.conversation=c.id order by m.sent_at desc,m.provider_id desc limit 50) h))
    order by l.created_at desc),'[]') from global_private.crm_conversations c join public.crm_leads l on l.id=c.lead_id
    where l.org_id=target and (manager or l.assignee=auth.uid()));
end $$;
revoke all on function public.global_conversations(uuid) from public,anon,authenticated;
grant execute on function public.global_conversations(uuid) to authenticated;
commit;
