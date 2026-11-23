-- Session heartbeat (SPEC.md §3 Sessions: "Close tab = end session").
--
-- While a session is open the app calls ping_session every 60 seconds.
-- end_stale_sessions (run by the scheduler every 5 minutes, see the next
-- migration) ends any open session whose last ping is over 3 minutes old.
-- end_my_session is the app's best-effort "end it now" when the tab closes.


-- A session can now also end with 'timeout' (ended by the scheduler).
-- 'tab_closed' stays for sessions the app ends as the tab closes.
alter table public.sessions
  drop constraint sessions_end_reason_check,
  add constraint sessions_end_reason_check
    check (end_reason in ('stopped', 'tab_closed', 'timeout'));

-- The scheduler looks for open sessions by last ping.
create index sessions_open_ping_idx on public.sessions (last_ping_at) where ended_at is null;


-- ---------------------------------------------------------------------------
-- ping_session: "this session is still open". Sets last_ping_at to the
-- database's clock. Only touches the signed-in person's own open session.
-- Returns true if it was still open, false if it had already ended (or
-- isn't theirs), so the app knows to show Finish.
--
-- If the last ping is already over 3 minutes old (say the laptop slept and
-- the 5-minute job hasn't run yet), the session counts as ended: it's ended
-- exactly as end_stale_sessions would end it, and the ping returns false.
-- So "no ping for 3 minutes = ended" holds no matter when the job runs.
-- ---------------------------------------------------------------------------
create function public.ping_session(p_session_id uuid)
returns boolean
language sql
security invoker   -- runs as the signed-in person, so row-level security applies too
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
      and s.last_ping_at < now() - interval '3 minutes'
    returning 1
  ),
  pinged as (
    update public.sessions s
    set last_ping_at = now()
    where s.id = p_session_id
      and s.user_id = (select auth.uid())
      and s.ended_at is null
      and s.last_ping_at >= now() - interval '3 minutes'
    returning 1
  )
  select exists (select 1 from pinged);
$$;

revoke execute on function public.ping_session(uuid) from public, anon;
grant execute on function public.ping_session(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- end_my_session: the app calls this as the tab closes (best effort; the
-- scheduler is the backup). Ends the person's own open session now:
-- ended_at = now(), a pause still going is added to paused_seconds,
-- end_reason = 'tab_closed'. Returns true if it ended a session.
-- ---------------------------------------------------------------------------
create function public.end_my_session(p_session_id uuid)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with ended as (
    update public.sessions s
    set ended_at = greatest(now(), s.started_at),
        paused_seconds = least(
          s.paused_seconds + coalesce(greatest(0, floor(extract(epoch from (now() - s.paused_at))))::int, 0),
          greatest(0, floor(extract(epoch from (greatest(now(), s.started_at) - s.started_at))))::int
        ),
        paused_at = null,
        end_reason = 'tab_closed'
    where s.id = p_session_id
      and s.user_id = (select auth.uid())
      and s.ended_at is null
    returning 1
  )
  select exists (select 1 from ended);
$$;

revoke execute on function public.end_my_session(uuid) from public, anon;
grant execute on function public.end_my_session(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- end_stale_sessions: ends every open session with no ping for 3 minutes.
--   ended_at       = last_ping_at (the last moment we know it was open)
--   paused_seconds += time paused up to last_ping_at, if it was paused
--   paused_at      = null
--   end_reason     = 'timeout'
-- Two guards keep one odd row from blocking the rest: ended_at is never
-- before started_at, and paused time never exceeds the session's length.
-- Returns how many sessions it ended.
--
-- Only the scheduler runs this. It's "security definer" (it must see every
-- person's sessions), so nobody else may call it: execute is taken away
-- from everyone; the scheduler runs it as the database owner.
-- ---------------------------------------------------------------------------
create function public.end_stale_sessions()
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
      and s.last_ping_at < now() - interval '3 minutes'
    returning 1
  )
  select count(*)::int from ended;
$$;

revoke execute on function public.end_stale_sessions() from public, anon, authenticated;
