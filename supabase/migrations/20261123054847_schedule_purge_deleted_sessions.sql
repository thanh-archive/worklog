-- Every day at 03:30 UTC, remove sessions deleted more than 30 days ago.
select cron.schedule(
  'purge-deleted-sessions',
  '30 3 * * *',
  $$ select public.purge_deleted_sessions(); $$
);
