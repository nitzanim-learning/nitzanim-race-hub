-- Apply only in an isolated, dedicated game project after review. No race tables.
create schema if not exists signal_private;
revoke all on schema signal_private from public, anon, authenticated;

create table if not exists signal_private.rooms (
  code text primary key,
  topic uuid not null default gen_random_uuid(),
  host uuid not null,
  expires_at timestamptz not null default now() + interval '4 hours',
  phase text not null default 'lobby' check (phase in ('lobby','play','clear','win')),
  stage integer not null default 0 check (stage between 0 and 3),
  run uuid not null default gen_random_uuid(),
  timed boolean not null default true,
  started_at timestamptz,
  deadline timestamptz,
  medals integer not null default 0,
  rev integer not null default 0
);
create table if not exists signal_private.seats (
  code text references signal_private.rooms on delete cascade,
  idx integer check (idx between 1 and 6),
  token uuid not null,
  step integer not null default 0,
  locked boolean not null default false,
  primary key (code, idx),
  unique (code, token)
);
alter table signal_private.rooms enable row level security;
alter table signal_private.seats enable row level security;

create or replace function signal_private.room_code() returns text
language sql volatile set search_path = '' as $$
  with entropy as materialized (select uuid_send(gen_random_uuid()) as bytes),
  alphabet as (select 'ACDEFHJKMNPRTUVWXY3479' as letters)
  select string_agg(substr(letters,1+(get_byte(bytes,i)%length(letters)),1),'' order by i)
  from entropy, alphabet, generate_series(0,4) as i
$$;

-- Game randomizer only. No secret or authorization depends on it.
create or replace function signal_private.symbol(p_run uuid, p_stage integer, p_idx integer, p_step integer)
returns integer language sql immutable set search_path = '' as $$
  select get_byte(decode(md5(p_run::text || ':' || p_stage::text || ':' || p_idx::text || ':' || p_step::text),'hex'), 0) % 6
$$;

create or replace function public.signal_room(
  p_action text, p_token uuid, p_code text default null, p_rev integer default null,
  p_symbol integer default null, p_timed boolean default true, p_run uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r signal_private.rooms%rowtype;
  me signal_private.seats%rowtype;
  teammate signal_private.seats%rowtype;
  n integer;
  slots integer;
  changed boolean := false;
  feedback text := '';
  stamp timestamptz := clock_timestamp();
  game jsonb;
begin
  if p_token is null or p_action is null or p_action not in ('create','join','read','start','pick','lock','next','again','reset','leave','remove') then
    return jsonb_build_object('error','bad_request');
  end if;
  if p_action = 'create' then
    -- Create is retry-safe, including simultaneous requests for the same session.
    perform pg_advisory_xact_lock(hashtextextended(p_token::text, 91721));
    select * into r from signal_private.rooms where host=p_token and expires_at>stamp order by expires_at desc limit 1 for update;
    if not found then
      delete from signal_private.rooms where expires_at<=stamp;
      for attempt in 1..5 loop
        insert into signal_private.rooms(code,host,timed)
          values (signal_private.room_code(),p_token,coalesce(p_timed,true))
          on conflict (code) do nothing returning * into r;
        exit when found;
      end loop;
      if r.code is null then return jsonb_build_object('error','busy'); end if;
      insert into signal_private.seats(code,idx,token) values(r.code,1,p_token);
      changed := true;
    end if;
  else
    if p_code is null or p_code !~ '^[ACDEFHJKMNPRTUVWXY3479]{5}$' then return jsonb_build_object('error','code'); end if;
    if p_action = 'read' then
      select * into r from signal_private.rooms where code=p_code and expires_at>stamp for share;
    else
      select * into r from signal_private.rooms where code=p_code and expires_at>stamp for update;
    end if;
    if not found then return jsonb_build_object('error','missing'); end if;
  end if;
  select s.* into me from signal_private.seats s where s.code=r.code and s.token=p_token;
  if not found then
    if p_action <> 'join' then return jsonb_build_object('error','seat'); end if;
    if r.phase <> 'lobby' then return jsonb_build_object('error','in_play'); end if;
    select i into n from generate_series(1,6) as i where not exists
      (select 1 from signal_private.seats s where s.code=r.code and s.idx=i) order by i limit 1;
    if n is null then return jsonb_build_object('error','full'); end if;
    insert into signal_private.seats(code,idx,token) values(r.code,n,p_token) returning * into me;
    changed := true;
  end if;
  stamp := clock_timestamp();
  slots := greatest(1,r.stage);
  if p_action in ('start','next','again','reset','remove') and r.host <> p_token then
    return jsonb_build_object('error','host');
  end if;
  if p_action = 'start' and r.phase = 'lobby' then
    select count(*) into n from signal_private.seats s where s.code=r.code;
    if n<2 then return jsonb_build_object('error','few'); end if;
    update signal_private.rooms set stage=0,phase='play',started_at=stamp,deadline=null where code=r.code returning * into r;
    changed := true;
  elsif p_action = 'pick' and p_run=r.run and p_rev = (r.stage*10+me.step) and r.phase = 'play' and me.step < slots then
    if p_symbol between 0 and 5 and p_symbol = signal_private.symbol(r.run,r.stage,me.idx,me.step) then
      update signal_private.seats set step=step+1 where code=r.code and idx=me.idx returning * into me;
      changed := true;
      feedback := 'correct';
    else feedback := 'wrong'; end if;
  elsif p_action = 'lock' and p_run=r.run and p_rev = 33 and r.phase='play' and r.stage=3 and me.step=slots and not me.locked then
    update signal_private.seats set locked=true where code=r.code and idx=me.idx returning * into me;
    changed := true;
  elsif p_action = 'next' and p_run=r.run and p_rev = r.stage and r.phase = 'clear' and r.stage < 3 then
    update signal_private.seats set step=0,locked=false where code=r.code;
    update signal_private.rooms set phase='play',stage=stage+1,started_at=stamp,
      deadline=case when timed then stamp + (45 + 15*stage) * interval '1 second' else null end
      where code=r.code returning * into r;
    select s.* into me from signal_private.seats s where s.code=r.code and s.token=p_token;
    slots := greatest(1,r.stage);
    changed := true;
  elsif (p_action = 'again' and r.phase='win') or p_action='reset' then
    update signal_private.seats set step=0,locked=false where code=r.code;
    update signal_private.rooms set phase='lobby',stage=0,run=gen_random_uuid(),started_at=null,deadline=null,medals=0
      where code=r.code returning * into r;
    select s.* into me from signal_private.seats s where s.code=r.code and s.token=p_token;
    slots := 1;
    changed := true;
  elsif p_action = 'remove' and r.phase = 'lobby' and p_symbol between 2 and 6 then
    delete from signal_private.seats where code=r.code and idx=p_symbol;
    changed := found;
  elsif p_action = 'leave' and r.phase = 'lobby' and r.host <> p_token then
    delete from signal_private.seats where code=r.code and idx=me.idx;
    update signal_private.rooms set rev=rev+1 where code=r.code returning * into r;
    perform realtime.send('{}'::jsonb, 'changed', 'signal:' || r.topic::text, false);
    return jsonb_build_object('left',true);
  end if;
  if changed and r.phase='play' and not exists (
    select 1 from signal_private.seats s where s.code=r.code and (s.step<slots or (r.stage=3 and not s.locked))
  ) then
    update signal_private.rooms set phase=case when stage=3 then 'win' else 'clear' end,
      medals=medals+case when stage>0 and (deadline is null or stamp<=deadline) then 1 else 0 end
      where code=r.code returning * into r;
  end if;
  if changed then
    update signal_private.rooms set rev=rev+1 where code=r.code returning * into r;
    perform realtime.send('{}'::jsonb, 'changed', 'signal:' || r.topic::text, false);
  end if;
  select s.* into teammate from signal_private.seats s where s.code=r.code
    order by (s.idx <= me.idx), s.idx limit 1;
  select jsonb_build_object(
    'code',r.code,'topic',r.topic,'run',r.run,'phase',r.phase,'stage',r.stage,'rev',r.rev,
    'deadline',r.deadline,'timed',r.timed,'medals',r.medals,'serverTime',stamp,
    'me',me.idx,'host',r.host=p_token,'step',me.step,'locked',me.locked,'slots',slots,
    'clue',case when r.phase='play' and teammate.step<slots then signal_private.symbol(r.run,r.stage,teammate.idx,teammate.step) else null end,
    'clueFor',teammate.idx,
    'players',(select jsonb_agg(jsonb_build_object('idx',s.idx,'step',s.step,'locked',s.locked) order by s.idx)
      from signal_private.seats s where s.code=r.code),'feedback',feedback
  ) into game;
  return game;
end $$;

revoke all on function public.signal_room(text,uuid,text,integer,integer,boolean,uuid) from public;
grant execute on function public.signal_room(text,uuid,text,integer,integer,boolean,uuid) to anon;
