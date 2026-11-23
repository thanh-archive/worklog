-- Editing and deleting sessions from the Log.
--
--   - Delete sets deleted_at; Undo clears it. Everything that reads sessions
--     ignores deleted ones (the app, the calendar feed), and a daily job
--     removes them for good after 30 days (next migration).
--   - A check on every update keeps the rules no matter who sends it:
--     a running session can't be edited or deleted; end must be after start
--     and not in the future; changing start or end resets paused time to 0;
--     a finished session can't be reopened.
--   - Row-level security: you can update and delete your own sessions only,
--     and never a running one.


alter table public.sessions add column deleted_at timestamptz;


create function public.check_session_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A running session: only the timer may change it (pause, stop, pings).
  if old.ended_at is null then
    if new.deleted_at is not null then
      raise exception 'A running session can''t be deleted.' using errcode = 'check_violation';
    end if;
    if new.started_at is distinct from old.started_at
       or new.project_id is distinct from old.project_id
       or new.question_id is distinct from old.question_id
       or new.goal is distinct from old.goal then
      raise exception 'A running session can''t be edited.' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.ended_at is null then
    raise exception 'A finished session can''t be reopened.' using errcode = 'check_violation';
  end if;

  -- Times edited by hand.
  if new.started_at is distinct from old.started_at or new.ended_at is distinct from old.ended_at then
    if new.ended_at <= new.started_at then
      raise exception 'End must be after start.' using errcode = 'check_violation';
    end if;
    if new.ended_at > now() + interval '1 minute' then  -- a minute's leeway for clock differences
      raise exception 'End can''t be in the future.' using errcode = 'check_violation';
    end if;
    new.paused_seconds := 0;
    new.paused_at := null;
  end if;

  return new;
end;
$$;

create trigger sessions_check_update
  before update on public.sessions
  for each row execute function public.check_session_update();


-- Your own sessions only, and never a running one. (Updating your own
-- sessions only is the existing "Update own sessions" policy; the check
-- above covers running ones.)
drop policy "Delete own sessions" on public.sessions;
create policy "Delete own finished sessions" on public.sessions
  for delete to authenticated
  using (user_id = (select auth.uid()) and ended_at is not null);


-- The calendar feed leaves out deleted sessions.
create or replace function public.calendar_feed_sessions(p_token text)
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
      where s.user_id = f.user_id and s.ended_at is not null and s.deleted_at is null
      order by s.started_at desc
      limit 5000
    ) x
  ), '[]'::jsonb) end
  from (select (select user_id from public.calendar_feeds where token = p_token) as user_id) f;
$$;


-- Removes sessions deleted more than 30 days ago. Only the scheduler runs it.
create function public.purge_deleted_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.sessions
    where deleted_at is not null and deleted_at < now() - interval '30 days'
    returning 1
  )
  select count(*)::int from gone;
$$;

revoke execute on function public.purge_deleted_sessions() from public, anon, authenticated;
