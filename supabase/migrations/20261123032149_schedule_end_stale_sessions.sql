-- Run end_stale_sessions() every 5 minutes (SPEC.md: "A job runs every 5
-- minutes and ends any session with no ping for 3 minutes").
--
-- pg_cron is Postgres's built-in scheduler; Supabase supports it. Jobs run
-- as the database owner, which is the only role allowed to call
-- end_stale_sessions().

create extension if not exists pg_cron with schema pg_catalog;

-- Scheduling under the same name again replaces the job, so this is safe
-- to run twice.
select cron.schedule(
  'end-stale-sessions',
  '*/5 * * * *',
  $$ select public.end_stale_sessions(); $$
);
