-- Question sync (SPEC.md §3 "Question sync"): Obsidian note → GitHub → app.
--
-- The work happens in the Edge Function supabase/functions/sync-questions.
-- This migration adds what it needs in the database:
--   1. people can set their own repo name (github_installation_id stays
--      server-only: the github-connect function checks it first)
--   2. apply_question_sync: writes one sync's changes in one transaction,
--      with the guardrails (never deletes; stops above 30% archived)
--   3. queue_question_syncs: starts a sync for every connected person; the
--      scheduler calls it (next migration). Its keys live in Supabase Vault.


-- ---------------------------------------------------------------------------
-- 1. Repo and file path
-- ---------------------------------------------------------------------------

-- The repo only works with the person's own GitHub installation (checked by
-- GitHub when the sync asks for access), so it's safe for them to set it.
grant update (github_repo) on public.users to authenticated;

alter table public.users
  add constraint users_github_repo_format
    check (github_repo is null or github_repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  add constraint users_questions_path_format
    check (char_length(questions_path) between 1 and 300
           and questions_path !~ '(^/|\.\.)');


-- ---------------------------------------------------------------------------
-- 2. apply_question_sync
--
-- Called by the sync function (service role only) with the changes it
-- worked out. In one transaction it:
--   - counts the person's live questions and how many this run would archive
--   - if that's more than 30%, writes nothing and logs 'stopped_big_change'
--   - otherwise adds, updates and archives, and logs 'ok' with the counts
-- There is no DELETE anywhere: removed questions are only archived, so their
-- history (times shown, sessions) stays.
--
-- p_adds:    [{"text": "...", "topic": "..."}]
-- p_updates: [{"id": "<uuid>", "text": "...", "topic": "..."}]
-- p_archives: question ids
-- Only the person's own live questions are touched; other ids are ignored.
-- ---------------------------------------------------------------------------
create function public.apply_question_sync(
  p_user_id uuid,
  p_file_hash text,
  p_adds jsonb,
  p_updates jsonb,
  p_archives uuid[]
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
  -- One sync per person at a time.
  perform pg_advisory_xact_lock(hashtext('question_sync:' || p_user_id::text));

  select count(*) into live_count
  from public.questions where user_id = p_user_id and archived_at is null;

  select count(*) into archive_count
  from public.questions
  where user_id = p_user_id and archived_at is null and id = any (coalesce(p_archives, '{}'));

  -- SPEC.md: if one run wants to archive more than 30% of live questions,
  -- it stops and logs stopped_big_change.
  if live_count > 0 and archive_count > live_count * 0.3 then
    insert into public.sync_runs (user_id, status, file_hash, error)
    values (p_user_id, 'stopped_big_change', p_file_hash,
            format('This sync wanted to archive %s of %s questions (over 30%%), so nothing was changed.',
                   archive_count, live_count));
    return jsonb_build_object('status', 'stopped_big_change', 'live', live_count, 'archive', archive_count);
  end if;

  insert into public.questions (user_id, text, topic)
  select p_user_id, trim(a ->> 'text'), coalesce(trim(a ->> 'topic'), '')
  from jsonb_array_elements(coalesce(p_adds, '[]'::jsonb)) a
  where coalesce(trim(a ->> 'text'), '') <> '';
  get diagnostics n_added = row_count;

  update public.questions q
  set text = trim(u ->> 'text'),
      topic = coalesce(trim(u ->> 'topic'), q.topic)
  from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) u
  where q.id = (u ->> 'id')::uuid
    and q.user_id = p_user_id
    and q.archived_at is null
    and coalesce(trim(u ->> 'text'), '') <> ''
    and (q.text, q.topic) is distinct from (trim(u ->> 'text'), coalesce(trim(u ->> 'topic'), q.topic));
  get diagnostics n_updated = row_count;

  update public.questions
  set archived_at = now()
  where user_id = p_user_id and archived_at is null and id = any (coalesce(p_archives, '{}'));
  get diagnostics n_archived = row_count;

  insert into public.sync_runs (user_id, status, file_hash, added, updated, archived)
  values (p_user_id, 'ok', p_file_hash, n_added, n_updated, n_archived);

  return jsonb_build_object('status', 'ok', 'added', n_added, 'updated', n_updated, 'archived', n_archived);
end;
$$;

revoke execute on function public.apply_question_sync(uuid, text, jsonb, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.apply_question_sync(uuid, text, jsonb, jsonb, uuid[]) to service_role;


-- ---------------------------------------------------------------------------
-- 3. queue_question_syncs
--
-- Starts one sync per connected person (installation and repo both set) by
-- calling the sync function over HTTP with pg_net. The function's address
-- and the shared key that proves the call comes from here are read from
-- Supabase Vault when this runs, so neither is in this file:
--   sync_questions_url  https://<project>.supabase.co/functions/v1/sync-questions
--   sync_cron_secret    the same value as the function's SYNC_CRON_SECRET
-- Returns how many syncs it started. Only the scheduler runs it.
-- ---------------------------------------------------------------------------
create function public.queue_question_syncs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  fn_url text;
  fn_secret text;
  person record;
  queued int := 0;
begin
  select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'sync_questions_url';
  select decrypted_secret into fn_secret from vault.decrypted_secrets where name = 'sync_cron_secret';
  if fn_url is null or fn_secret is null then
    raise warning 'queue_question_syncs: add sync_questions_url and sync_cron_secret to Vault';
    return 0;
  end if;

  for person in
    select id from public.users
    where github_installation_id is not null and github_repo is not null
  loop
    perform net.http_post(
      url := fn_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', fn_secret),
      body := jsonb_build_object('user_id', person.id),
      timeout_milliseconds := 120000
    );
    queued := queued + 1;
  end loop;

  return queued;
end;
$$;

revoke execute on function public.queue_question_syncs() from public, anon, authenticated;
