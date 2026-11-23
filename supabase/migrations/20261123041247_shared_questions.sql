-- Shared questions: Explore draws from one list for everyone.
--
--   - questions: one shared list. Anyone signed in can read it; only the
--     sync function (service role) writes it.
--   - question_views: each person's own times_shown / last_shown_at, so
--     Surprise me still weighs questions by what *you* have seen.
--   - The sync reads repo, file path and installation id from Supabase
--     secrets, so the per-person GitHub columns and the Connect flow go.
--   - sync_runs: one log for the shared sync, read by the server only.


-- ---------------------------------------------------------------------------
-- 1. Each person's view counts
-- ---------------------------------------------------------------------------
create table public.question_views (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.users (id) on delete cascade,
  question_id   uuid not null references public.questions (id) on delete cascade,
  times_shown   int not null default 0 check (times_shown >= 0),
  last_shown_at timestamptz,
  created_at    timestamptz not null default now(),
  unique (user_id, question_id)
);

-- Keep everyone's counts so far.
insert into public.question_views (user_id, question_id, times_shown, last_shown_at)
select user_id, id, times_shown, last_shown_at
from public.questions
where times_shown > 0 or last_shown_at is not null;

alter table public.question_views enable row level security;

create policy "Read own question views" on public.question_views
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own question views" on public.question_views
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Update own question views" on public.question_views
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update on public.question_views to authenticated;


-- ---------------------------------------------------------------------------
-- 2. questions becomes one shared list
-- ---------------------------------------------------------------------------

-- Sessions point at a question by id alone (questions no longer belong to
-- a person).
alter table public.sessions
  drop constraint sessions_question_id_user_id_fkey,
  add constraint sessions_question_id_fkey foreign key (question_id) references public.questions (id);

drop policy "Read own questions" on public.questions;
drop policy "Update own questions" on public.questions;
drop function public.mark_question_shown(uuid);

alter table public.questions drop constraint questions_id_user_id_key;
drop index public.questions_user_id_idx;
alter table public.questions
  drop column user_id,
  drop column times_shown,
  drop column last_shown_at;

-- Read-only for everyone signed in; no insert, update or delete.
revoke insert, update, delete on public.questions from anon, authenticated;
grant select on public.questions to authenticated;
create policy "Anyone signed in can read questions" on public.questions
  for select to authenticated using (true);

-- Surprise me showed a question: +1 to *your* count, last shown = now.
create function public.mark_question_shown(p_question_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.question_views (user_id, question_id, times_shown, last_shown_at)
  values ((select auth.uid()), p_question_id, 1, now())
  on conflict (user_id, question_id) do update
    set times_shown = public.question_views.times_shown + 1,
        last_shown_at = now();
$$;

revoke execute on function public.mark_question_shown(uuid) from public, anon;
grant execute on function public.mark_question_shown(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 3. One sync for the shared list
-- ---------------------------------------------------------------------------

-- The log is the server's: nobody reads it directly. user_id is who pressed
-- Sync now (empty for the scheduled sync).
drop policy "Read own sync runs" on public.sync_runs;
revoke select on public.sync_runs from anon, authenticated;
alter table public.sync_runs alter column user_id drop not null;
create index sync_runs_finished_idx on public.sync_runs (finished_at desc);

-- Same guardrails as before (never deletes; over 30% archived = stop and
-- write nothing), now over the shared list.
drop function public.apply_question_sync(uuid, text, jsonb, jsonb, uuid[]);

create function public.apply_question_sync(
  p_file_hash text,
  p_adds jsonb,
  p_updates jsonb,
  p_archives uuid[],
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  live_count int;
  archive_count int;
  n_added int := 0;
  n_updated int := 0;
  n_archived int := 0;
begin
  -- One sync at a time.
  perform pg_advisory_xact_lock(hashtext('question_sync'));

  select count(*) into live_count from public.questions where archived_at is null;
  select count(*) into archive_count
  from public.questions where archived_at is null and id = any (coalesce(p_archives, '{}'));

  if live_count > 0 and archive_count > live_count * 0.3 then
    insert into public.sync_runs (user_id, status, file_hash, error)
    values (p_user_id, 'stopped_big_change', p_file_hash,
            format('This sync wanted to archive %s of %s questions (over 30%%), so nothing was changed.',
                   archive_count, live_count));
    return jsonb_build_object('status', 'stopped_big_change', 'live', live_count, 'archive', archive_count);
  end if;

  insert into public.questions (text, topic)
  select trim(a ->> 'text'), coalesce(trim(a ->> 'topic'), '')
  from jsonb_array_elements(coalesce(p_adds, '[]'::jsonb)) a
  where coalesce(trim(a ->> 'text'), '') <> '';
  get diagnostics n_added = row_count;

  update public.questions q
  set text = trim(u ->> 'text'),
      topic = coalesce(trim(u ->> 'topic'), q.topic)
  from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) u
  where q.id = (u ->> 'id')::uuid
    and q.archived_at is null
    and coalesce(trim(u ->> 'text'), '') <> ''
    and (q.text, q.topic) is distinct from (trim(u ->> 'text'), coalesce(trim(u ->> 'topic'), q.topic));
  get diagnostics n_updated = row_count;

  update public.questions
  set archived_at = now()
  where archived_at is null and id = any (coalesce(p_archives, '{}'));
  get diagnostics n_archived = row_count;

  insert into public.sync_runs (user_id, status, file_hash, added, updated, archived)
  values (p_user_id, 'ok', p_file_hash, n_added, n_updated, n_archived);

  return jsonb_build_object('status', 'ok', 'added', n_added, 'updated', n_updated, 'archived', n_archived);
end;
$$;

revoke execute on function public.apply_question_sync(text, jsonb, jsonb, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.apply_question_sync(text, jsonb, jsonb, uuid[], uuid) to service_role;

-- The every-2-days job now starts one sync (not one per person). Same name,
-- so the existing schedule keeps calling it. Keys still come from Vault.
create or replace function public.queue_question_syncs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  fn_url text;
  fn_secret text;
begin
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'sync_questions_url';
  select decrypted_secret into fn_secret from vault.decrypted_secrets where name = 'sync_cron_secret';
  if fn_url is null or fn_secret is null then
    raise warning 'queue_question_syncs: add sync_questions_url and sync_cron_secret to Vault';
    return 0;
  end if;

  perform net.http_post(
    url := fn_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', fn_secret),
    body := jsonb_build_object('scheduled', true),
    timeout_milliseconds := 120000
  );
  return 1;
end;
$$;

revoke execute on function public.queue_question_syncs() from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. The per-person GitHub settings go
-- ---------------------------------------------------------------------------
-- (Their format checks and the update grant on github_repo go with them.)
alter table public.users
  drop column github_repo,
  drop column github_installation_id,
  drop column questions_path;
