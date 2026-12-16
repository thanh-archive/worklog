-- analyze-period reads a person's time zone, sessions and project names
-- with the service role. The schema doesn't give the service role the
-- default grants, so allow reading (only reading) these three tables.
grant select on public.users, public.sessions, public.projects to service_role;
