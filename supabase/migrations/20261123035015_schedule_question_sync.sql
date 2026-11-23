-- Sync questions for every connected person every 2 days (SPEC.md: "A
-- scheduled job runs every 2 days, plus a Sync now button").
--
-- pg_net lets the database make web requests; queue_question_syncs uses it
-- to call the sync-questions Edge Function once per person. pg_cron (turned
-- on by the heartbeat migration) runs it at 06:00 UTC on every other day.
-- No keys here: queue_question_syncs reads them from Supabase Vault.

create extension if not exists pg_net;

select cron.schedule(
  'sync-questions',
  '0 6 */2 * *',
  $$ select public.queue_question_syncs(); $$
);
