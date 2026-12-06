begin;
alter table global_private.crm_conversations add column control_version integer not null default 0;
create table global_private.whatsapp_templates (
  phone_id text references global_private.whatsapp_channels, name text check(name ~ '^[a-z0-9_]{1,128}$'),
  language text check(language ~ '^[A-Za-z_]{2,12}$'), active boolean not null default false, primary key(phone_id,name,language)
);
create table global_private.followup_controls (
  conversation uuid references global_private.crm_conversations, version integer, actor uuid not null references auth.users,
  operation text not null, proof text not null check(length(proof) between 4 and 180), changed_at timestamptz not null default clock_timestamp(),
  primary key(conversation,version)
);
create table global_private.crm_followups (
  id uuid primary key, conversation uuid not null references global_private.crm_conversations, phone_id text not null,
  name text not null, language text not null, due_at timestamptz not null, maker uuid not null references auth.users,
  control_version integer not null, state text not null default 'scheduled' check(state in('scheduled','suppressed','dispatching','accepted','unknown','rejected')),
  claimed_by uuid references auth.users, claim_id uuid unique, claimed_at timestamptz, provider_id text check(length(provider_id) between 1 and 200),
  foreign key(phone_id,name,language) references global_private.whatsapp_templates, unique(phone_id,provider_id)
);
create table global_private.whatsapp_delivery_status (
  phone_id text references global_private.whatsapp_channels, provider_id text not null check(length(provider_id) between 1 and 200),
  destination text not null check(destination ~ '^[0-9]{4,20}$'), status text check(status in('sent','delivered','read','failed')),
  recorded_at timestamptz not null, primary key(phone_id,provider_id,destination,status)
);
alter table global_private.whatsapp_templates enable row level security;
alter table global_private.followup_controls enable row level security;
alter table global_private.crm_followups enable row level security;
alter table global_private.whatsapp_delivery_status enable row level security;
revoke all on global_private.whatsapp_templates,global_private.followup_controls,global_private.crm_followups,global_private.whatsapp_delivery_status from public,anon,authenticated;

create function global_private.suppress_followups() returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.control_version:=old.control_version+1;
  if not new.opted_in or new.staff_control then
    update global_private.crm_followups set state='suppressed' where conversation=new.id and state='scheduled';
  end if;
  return new;
end $$;
create trigger followup_consent_guard before update of opted_in,staff_control on global_private.crm_conversations
  for each row execute function global_private.suppress_followups();
revoke all on function global_private.suppress_followups() from public,anon,authenticated;

create function global_private.assigned_conversation(target uuid,item uuid) returns global_private.crm_conversations language plpgsql security definer set search_path='' as $$
declare c global_private.crm_conversations;
begin
  if not global_private.allowed(target,'M09','crm.assigned') then raise insufficient_privilege; end if;
  select v.* into c from global_private.crm_conversations v join public.crm_leads l on l.id=v.lead_id
    where v.id=item and l.org_id=target and l.assignee=auth.uid() for update of v,l;
  if not found then raise insufficient_privilege; end if;
  return c;
end $$;
revoke all on function global_private.assigned_conversation(uuid,uuid) from public,anon,authenticated;

create function public.global_conversation_control(target uuid,item uuid,expected integer,operation text,proof text)
returns void language plpgsql security definer set search_path='' as $$
declare c global_private.crm_conversations;
begin
  c:=global_private.assigned_conversation(target,item);
  if operation is null or operation not in('opt_in','opt_out','takeover','resume') or proof is null or length(trim(proof)) not between 4 and 180 then raise check_violation; end if;
  if c.control_version is distinct from expected or (operation in('opt_in','opt_out') and c.opted_in=(operation='opt_in'))
    or (operation in('takeover','resume') and c.staff_control=(operation='takeover')) then raise check_violation; end if;
  if operation in('opt_in','opt_out') then update global_private.crm_conversations set opted_in=operation='opt_in' where id=item;
  else update global_private.crm_conversations set staff_control=operation='takeover' where id=item; end if;
  insert into global_private.followup_controls(conversation,version,actor,operation,proof) values(item,expected+1,auth.uid(),operation,trim(proof));
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'followup.'||operation,item);
end $$;
create function public.global_followup_schedule(target uuid,item uuid,attempt uuid,expected integer,template text,locale text,due timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare c global_private.crm_conversations; prior global_private.crm_followups;
begin
  c:=global_private.assigned_conversation(target,item);
  select * into prior from global_private.crm_followups where id=attempt;
  if found then
    if (prior.conversation,prior.maker,prior.name,prior.language,prior.due_at,prior.control_version) is not distinct from
      (item,auth.uid(),template,locale,due,expected) then return; end if; raise unique_violation;
  end if;
  if expected is distinct from c.control_version or not c.opted_in or c.staff_control or not isfinite(due) or due<=clock_timestamp()
    or not exists(select from global_private.whatsapp_templates t join global_private.whatsapp_channels h using(phone_id) where t.phone_id=c.phone_id and t.name=template and t.language=locale and t.active and h.active)
    then raise insufficient_privilege; end if;
  insert into global_private.crm_followups(id,conversation,phone_id,name,language,due_at,maker,control_version)
    values(attempt,item,c.phone_id,template,locale,due,auth.uid(),expected);
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'followup.scheduled',attempt);
end $$;

create function public.global_followup_claim(target uuid,item uuid,phone text,account text,capability text,attempt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c global_private.crm_conversations; f global_private.crm_followups; ch global_private.whatsapp_channels;
begin
  ch:=global_private.whatsapp_channel(phone,account,capability);
  if ch.org_id<>target then raise insufficient_privilege; end if;
  select * into f from global_private.crm_followups where id=item and phone_id=phone;
  c:=global_private.assigned_conversation(target,f.conversation);
  select * into f from global_private.crm_followups where id=item for update;
  if f.state<>'scheduled' or f.due_at>clock_timestamp() or not c.opted_in or c.staff_control or f.control_version<>c.control_version
    or not exists(select from global_private.whatsapp_templates where phone_id=phone and name=f.name and language=f.language and active)
    then raise insufficient_privilege; end if;
  update global_private.crm_followups set state='dispatching',claimed_at=clock_timestamp(),claimed_by=auth.uid(),claim_id=attempt where id=item;
  insert into public.activity_log(actor,org_id,event,resource) values(auth.uid(),target,'followup.dispatching',item);
  return jsonb_build_object('contact',c.contact,'name',f.name,'language',f.language);
end $$;
create function public.global_followup_result(phone text,account text,capability text,attempt uuid,outcome text,message_id text)
returns void language plpgsql security definer set search_path='' as $$
declare ch global_private.whatsapp_channels;
begin
  ch:=global_private.whatsapp_channel(phone,account,capability);
  if outcome is null or outcome not in('accepted','unknown','rejected') or (outcome='accepted')<>(message_id is not null) then raise check_violation; end if;
  update global_private.crm_followups set state=outcome,provider_id=message_id where phone_id=ch.phone_id and claim_id=attempt and state='dispatching' and claimed_by=auth.uid();
  if not found and not exists(select from global_private.crm_followups where phone_id=ch.phone_id and claim_id=attempt and state=outcome
    and claimed_by=auth.uid() and provider_id is not distinct from message_id) then raise insufficient_privilege; end if;
end $$;

create function public.global_whatsapp_statuses(phone text,account text,capability text,events jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare ch global_private.whatsapp_channels; e jsonb;
begin
  ch:=global_private.whatsapp_channel(phone,account,capability);
  if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) not between 1 and 1000 then raise check_violation; end if;
  for e in select value from jsonb_array_elements(events) loop
    if coalesce(e->>'timestamp','') !~ '^[0-9]{1,11}$' then raise check_violation; end if;
    insert into global_private.whatsapp_delivery_status values(ch.phone_id,e->>'id',e->>'contact',e->>'status',to_timestamp((e->>'timestamp')::bigint))
      on conflict(phone_id,provider_id,destination,status) do nothing;
  end loop;
end $$;
create function public.global_followup_desk(target uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=global_private.allowed(target,'M09','crm.intake'); worker boolean:=global_private.allowed(target,'M09','crm.assigned');
begin
  if not(manager or worker) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_object_agg(c.id::text,jsonb_build_object('version',c.control_version,'phone',c.phone_id,
    'templates',(select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'language',t.language) order by t.name,t.language),'[]')
      from global_private.whatsapp_templates t where t.phone_id=c.phone_id and t.active),
    'jobs',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'language',f.language,'due',f.due_at,
      'state',coalesce((select s.status from global_private.whatsapp_delivery_status s where s.phone_id=f.phone_id and s.provider_id=f.provider_id and s.destination=c.contact
        order by case s.status when 'read' then 4 when 'delivered' then 3 when 'failed' then 2 else 1 end desc limit 1),
        case when f.state='dispatching' and clock_timestamp()>f.claimed_at+interval '2 minutes' then 'unknown' else f.state end),
      'dueNow',f.state='scheduled' and f.due_at<=now() and c.opted_in and not c.staff_control and l.assignee=auth.uid())
      order by f.due_at desc),'[]') from global_private.crm_followups f where f.conversation=c.id))),'{}')
    from global_private.crm_conversations c join public.crm_leads l on l.id=c.lead_id where l.org_id=target and (manager or l.assignee=auth.uid()));
end $$;
revoke all on function public.global_conversation_control(uuid,uuid,integer,text,text),public.global_followup_schedule(uuid,uuid,uuid,integer,text,text,timestamptz),
  public.global_followup_claim(uuid,uuid,text,text,text,uuid),public.global_followup_result(text,text,text,uuid,text,text),public.global_followup_desk(uuid),
  public.global_whatsapp_statuses(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.global_conversation_control(uuid,uuid,integer,text,text),public.global_followup_schedule(uuid,uuid,uuid,integer,text,text,timestamptz),
  public.global_followup_claim(uuid,uuid,text,text,text,uuid),public.global_followup_result(text,text,text,uuid,text,text),public.global_followup_desk(uuid) to authenticated;
grant execute on function public.global_whatsapp_statuses(text,text,text,jsonb) to anon;
commit;
