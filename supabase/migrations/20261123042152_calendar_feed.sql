-- Calendar feed: your finished sessions as a calendar you can subscribe to
-- (Google Calendar, Apple Calendar, Outlook) at /cal/<token>.ics.
--
-- The token is the only key to the feed, so:
--   - it's long and random (two random UUIDs, 64 hex characters) and made
--     here, on the server
--   - nobody can read the table directly; you get your own token through
--     the functions below, which only ever touch the signed-in person's row
--   - "Stop showing" replaces it, so every old link returns nothing
--   - the feed itself is read by the calendar-feed Edge Function (service
--     role) through calendar_feed_sessions, which returns the token owner's
--     finished sessions and no one else's


create table public.calendar_feeds (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references public.users (id) on delete cascade,
  token       text not null unique check (token ~ '^[0-9a-f]{64}$'),
  google      boolean not null default false,  -- you pressed "Add to Google Calendar"
  created_at  timestamptz not null default now(),
  replaced_at timestamptz                       -- last "Stop showing"
);

-- No policies and no grants: only the functions below (and the server) use it.
alter table public.calendar_feeds enable row level security;
revoke all on public.calendar_feeds from anon, authenticated;


-- A new random token: 2 × 122 random bits from gen_random_uuid().
create function public.new_calendar_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

revoke execute on function public.new_calendar_token() from public, anon, authenticated;


-- Your feed (token + whether you added it to Google). p_create = make one
-- if you don't have one yet; otherwise you get no row.
create function public.my_calendar_feed(p_create boolean default false)
returns table (token text, google boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  if p_create then
    insert into public.calendar_feeds (user_id, token)
    values (me, public.new_calendar_token())
    on conflict (user_id) do nothing;
  end if;
  return query select f.token, f.google from public.calendar_feeds f where f.user_id = me;
end;
$$;

-- "Add to Google Calendar": makes your feed if needed and remembers you
-- added it (Settings then shows "Showing in Google Calendar").
create function public.mark_calendar_in_google()
returns table (token text, google boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  insert into public.calendar_feeds (user_id, token, google)
  values (me, public.new_calendar_token(), true)
  on conflict (user_id) do update set google = true;
  return query select f.token, f.google from public.calendar_feeds f where f.user_id = me;
end;
$$;

-- "Stop showing": a brand-new token, so every old link stops working.
create function public.replace_calendar_token()
returns table (token text, google boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  insert into public.calendar_feeds (user_id, token)
  values (me, public.new_calendar_token())
  on conflict (user_id) do update
    set token = public.new_calendar_token(), google = false, replaced_at = now();
  return query select f.token, f.google from public.calendar_feeds f where f.user_id = me;
end;
$$;

revoke execute on function public.my_calendar_feed(boolean) from public, anon;
revoke execute on function public.mark_calendar_in_google() from public, anon;
revoke execute on function public.replace_calendar_token() from public, anon;
grant execute on function public.my_calendar_feed(boolean) to authenticated;
grant execute on function public.mark_calendar_in_google() to authenticated;
grant execute on function public.replace_calendar_token() to authenticated;


-- What the feed shows for a token: the owner's finished sessions, newest
-- first (at most 5,000), with the project name. Null if no feed has this
-- token (a wrong or replaced link). Only the calendar-feed Edge Function
-- (service role) may call it.
create function public.calendar_feed_sessions(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when f.user_id is null then null else coalesce((
    select jsonb_agg(row_to_json(x) order by x.started_at desc)
    from (
      select s.id, s.goal, s.outcome, s.output, s.started_at, s.ended_at, s.paused_seconds,
             p.name as project_name
      from public.sessions s
      left join public.projects p on p.id = s.project_id
      where s.user_id = f.user_id and s.ended_at is not null
      order by s.started_at desc
      limit 5000
    ) x
  ), '[]'::jsonb) end
  from (select (select user_id from public.calendar_feeds where token = p_token) as user_id) f;
$$;

revoke execute on function public.calendar_feed_sessions(text) from public, anon, authenticated;
grant execute on function public.calendar_feed_sessions(text) to service_role;
