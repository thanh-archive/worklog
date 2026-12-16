-- What kind of work a session was, for the analysis: set by the
-- classify-session Edge Function (one Haiku call from the goal and output)
-- after the session is saved. Empty until then, or if the call failed.
alter table public.sessions add column work_type text
  check (work_type in ('writing', 'building', 'reading', 'planning', 'admin', 'other'));

-- The function writes it with the service role, which may change this one
-- column and nothing else.
grant update (work_type) on public.sessions to service_role;
