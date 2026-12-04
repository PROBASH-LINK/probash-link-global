begin;
create table global_private.contact_intake (
 id uuid primary key default gen_random_uuid(), retry_key uuid unique not null,
 throttle_key text not null, category text not null check(category in ('support','partnership','subscription')),
 email text not null check(length(email) between 3 and 254), subject text not null check(length(subject) between 4 and 140),
 created_at timestamptz not null default now()
);
alter table global_private.contact_intake enable row level security;
create index contact_rate on global_private.contact_intake(throttle_key,created_at);
revoke all on global_private.contact_intake from public,anon,authenticated;
-- Only the server's restricted intake role may submit. Never expose throttle keys to callers.
create function global_private.contact_submit(attempt uuid, bucket text, topic text, reply_to text, message text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if bucket !~ '^[0-9a-f]{64}$' or bucket is null then raise exception 'Invalid rate key'; end if;
 perform pg_advisory_xact_lock(hashtextextended(bucket,0));
 if exists(select 1 from global_private.contact_intake where retry_key=attempt and throttle_key=bucket) then return; end if;
 if (select count(*) from global_private.contact_intake where throttle_key=bucket and created_at>now()-interval '10 minutes')>=5 then raise exception 'Rate limit' using errcode='PL429'; end if;
 insert into global_private.contact_intake(retry_key,throttle_key,category,email,subject) values(attempt,bucket,topic,lower(trim(reply_to)),trim(message)) on conflict(retry_key) do nothing;
end $$;
revoke all on function global_private.contact_submit(uuid,text,text,text,text) from public,anon,authenticated;
commit;