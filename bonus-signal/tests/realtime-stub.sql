-- Test-only stand-in for Supabase sending a Broadcast notification after commit.
create role anon nologin;
create role authenticated nologin;
create schema realtime;
create function realtime.send(payload jsonb, event text, topic text, is_private boolean)
returns void language sql set search_path = '' as $$
  select pg_notify('signal_change', jsonb_build_object('topic',topic,'event',event,'payload',payload)::text)
$$;
