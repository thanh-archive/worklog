-- A hash of just the sessions an analysis was written from. analyze-period
-- compares it before reading calendars (the slow part): when the sessions
-- haven't changed, the saved analysis will probably do, so the browser isn't
-- shown a progress checklist for a review that then appears at once.
alter table public.period_analyses add column sessions_hash text;
