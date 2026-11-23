-- The sync-questions Edge Function runs as service_role. That role skips
-- row-level security, but on this project new tables aren't opened to it
-- automatically, so it still needs table permissions. Without these it
-- couldn't read the questions ("Couldn't read the current questions") or
-- log runs in sync_runs.
--
-- Only what the function does directly. Writing questions goes through
-- apply_question_sync, which runs with its owner's rights.
grant select on public.questions to service_role;
grant select, insert on public.sync_runs to service_role;
