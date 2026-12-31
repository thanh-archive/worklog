-- Using Worklog without signing in. A visitor's projects and sessions stay
-- in their browser, so nothing of theirs is stored here. Two small changes:


-- 1. Explore for visitors: anyone may read the live questions (their text,
--    topic and date), and nothing else. Archived ones stay hidden.
--    Still read-only: no insert, update or delete.
revoke select on public.questions from anon;
grant select (id, text, topic, archived_at, created_at) on public.questions to anon;
create policy "Visitors can read live questions" on public.questions
  for select to anon using (archived_at is null);


-- 2. After signing in, a visitor's earlier sessions are copied into their
--    account, so they can be older than the account. Charts and Analyze only
--    look back to users.created_at; this moves it back to the person's own
--    first session. It takes no input and only touches their own row.
create function public.count_from_first_session()
returns void
language sql
security definer   -- people can't change created_at themselves
set search_path = ''
as $$
  update public.users u
  set created_at = least(u.created_at, (
    select min(s.started_at) from public.sessions s
    where s.user_id = u.id and s.deleted_at is null
  ))
  where u.id = (select auth.uid());
$$;

revoke execute on function public.count_from_first_session() from public, anon;
grant execute on function public.count_from_first_session() to authenticated;
