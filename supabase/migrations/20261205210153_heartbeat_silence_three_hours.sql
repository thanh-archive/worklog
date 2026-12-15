-- Silence window: 3 minutes -> 3 hours.
--
-- Why: Safari suspends a hidden tab 8 minutes after it's hidden, and a
-- suspended tab runs no timers, so it can't ping. With a 3-minute window,
-- every session in a background Safari tab was ended at ~8 minutes
-- (end_reason = timeout) while the person was still working.
--
-- Now silence alone only ends a session after 3 hours. Coming back to the
-- tab sends a ping right away (the app pings when the tab becomes visible),
-- so within 3 hours the session simply carries on. Closing the tab still
-- ends it at once (end_my_session); this job is the backup for tabs that
-- never come back. Trade-off: laptop sleep under 3 hours counts as session
-- time.
--
-- Same two functions as *_session_heartbeat.sql, only the interval changes.
-- "create or replace" keeps the existing permissions.

create or replace function public.ping_session(p_session_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with stale as (
    update public.sessions s
    set ended_at = greatest(s.last_ping_at, s.started_at),
        paused_seconds = least(
          s.paused_seconds + coalesce(greatest(0, floor(extract(epoch from (s.last_ping_at - s.paused_at))))::int, 0),
          greatest(0, floor(extract(epoch from (greatest(s.last_ping_at, s.started_at) - s.started_at))))::int
        ),
        paused_at = null,
        end_reason = 'timeout'
    where s.id = p_session_id
      and s.user_id = (select auth.uid())
      and s.ended_at is null
      and s.last_ping_at < now() - interval '3 hours'
    returning 1
  ),
  pinged as (
    update public.sessions s
    set last_ping_at = now()
    where s.id = p_session_id
      and s.user_id = (select auth.uid())
      and s.ended_at is null
      and s.last_ping_at >= now() - interval '3 hours'
    returning 1
  )
  select exists (select 1 from pinged);
$$;

create or replace function public.end_stale_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with ended as (
    update public.sessions s
    set ended_at = greatest(s.last_ping_at, s.started_at),
        paused_seconds = least(
          s.paused_seconds + coalesce(greatest(0, floor(extract(epoch from (s.last_ping_at - s.paused_at))))::int, 0),
          greatest(0, floor(extract(epoch from (greatest(s.last_ping_at, s.started_at) - s.started_at))))::int
        ),
        paused_at = null,
        end_reason = 'timeout'
    where s.ended_at is null
      and s.last_ping_at < now() - interval '3 hours'
    returning 1
  )
  select count(*)::int from ended;
$$;
