-- Clean questions for everyone, from your own lines.
--
-- The note (Questions.md) is never changed. Each question now keeps:
--   source_text  the line in the note it came from, exactly as you wrote it
--   text         the clean version other people read
--
-- question_lines remembers every note line the sync has already handled:
-- the question it became, or none (a to-do, or a near-duplicate merged into
-- another question is still linked to that question). A line already in
-- this table is "unchanged" and is never sent to the AI again; only new or
-- edited lines are.


alter table public.questions add column source_text text;


create table public.question_lines (
  id             uuid primary key default gen_random_uuid(),
  source_key     text not null unique,  -- the line with spacing tidied, for matching
  source_text    text not null,         -- the line as written
  source_heading text not null default '', -- the section heading it sat under, as written
  question_id    uuid references public.questions (id) on delete set null, -- empty = skipped
  created_at     timestamptz not null default now()
);

-- Bookkeeping for the sync only.
alter table public.question_lines enable row level security;
revoke all on public.question_lines from anon, authenticated;
grant select on public.question_lines to service_role;


-- One sync's changes, in one transaction. Same guardrails as before: no
-- question is ever deleted, and if more than 30% of live questions would be
-- archived, nothing is written and the run is logged as stopped_big_change.
--
-- p_new:     [{"id", "text", "topic", "source_text"}]   new questions
-- p_updates: [{"id", "text", "topic", "source_text"}]   live questions to change
--            (an edited line keeps its question, so its history stays)
-- p_archives: question ids whose lines are all gone
-- p_lines:   [{"source_key", "source_text", "source_heading", "question_id"}]
--            lines handled this run (question_id null = skipped)
-- p_removed_lines: source_keys no longer in the note
drop function public.apply_question_sync(text, jsonb, jsonb, uuid[], uuid);

create function public.apply_question_sync(
  p_file_hash text,
  p_new jsonb,
  p_updates jsonb,
  p_archives uuid[],
  p_lines jsonb,
  p_removed_lines text[],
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

  insert into public.questions (id, text, topic, source_text)
  select (a ->> 'id')::uuid, trim(a ->> 'text'), coalesce(trim(a ->> 'topic'), ''), a ->> 'source_text'
  from jsonb_array_elements(coalesce(p_new, '[]'::jsonb)) a
  where coalesce(trim(a ->> 'text'), '') <> '';
  get diagnostics n_added = row_count;

  update public.questions q
  set text = trim(u ->> 'text'),
      topic = coalesce(trim(u ->> 'topic'), q.topic),
      source_text = coalesce(u ->> 'source_text', q.source_text)
  from jsonb_array_elements(coalesce(p_updates, '[]'::jsonb)) u
  where q.id = (u ->> 'id')::uuid
    and q.archived_at is null
    and coalesce(trim(u ->> 'text'), '') <> ''
    and (q.text, q.topic, q.source_text) is distinct from
        (trim(u ->> 'text'), coalesce(trim(u ->> 'topic'), q.topic), coalesce(u ->> 'source_text', q.source_text));
  get diagnostics n_updated = row_count;

  update public.questions
  set archived_at = now()
  where archived_at is null and id = any (coalesce(p_archives, '{}'));
  get diagnostics n_archived = row_count;

  delete from public.question_lines where source_key = any (coalesce(p_removed_lines, '{}'));

  -- Lines may only point at questions that exist (a made-up id is stored
  -- as "skipped" rather than failing the whole sync).
  insert into public.question_lines (source_key, source_text, source_heading, question_id)
  select l ->> 'source_key', l ->> 'source_text', coalesce(l ->> 'source_heading', ''),
         (select q.id from public.questions q where q.id = (l ->> 'question_id')::uuid)
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
  where coalesce(l ->> 'source_key', '') <> ''
  on conflict (source_key) do update
    set source_text = excluded.source_text,
        source_heading = excluded.source_heading,
        question_id = excluded.question_id;

  insert into public.sync_runs (user_id, status, file_hash, added, updated, archived)
  values (p_user_id, 'ok', p_file_hash, n_added, n_updated, n_archived);

  return jsonb_build_object('status', 'ok', 'added', n_added, 'updated', n_updated, 'archived', n_archived);
end;
$$;

revoke execute on function public.apply_question_sync(text, jsonb, jsonb, uuid[], jsonb, text[], uuid) from public, anon, authenticated;
grant execute on function public.apply_question_sync(text, jsonb, jsonb, uuid[], jsonb, text[], uuid) to service_role;
