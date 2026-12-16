-- Calendars people connect for the analysis (Settings → "Use my calendar
-- in analysis"): their calendar's secret iCal link.
--
-- The link is a secret (anyone with it can read the whole calendar), so:
--   - only the server (service role) can read the url column; the app can
--     see just id and created_at of its own rows, and delete them
--   - rows are only ever added by the save-calendar Edge Function, after it
--     has checked the link (https, a known calendar host, a real calendar)
--   - at most 3 per person


create table public.calendar_sources (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id) on delete cascade,
  url        text not null check (url like 'https://%' and length(url) <= 2048),
  created_at timestamptz not null default now(),
  unique (user_id, url)
);

alter table public.calendar_sources enable row level security;

-- Start from nothing (Supabase grants everything on new tables by default),
-- then allow only this:
revoke all on public.calendar_sources from anon, authenticated;
grant select (id, created_at) on public.calendar_sources to authenticated;  -- never url
grant delete on public.calendar_sources to authenticated;
grant select, insert, delete on public.calendar_sources to service_role;

create policy "See your own calendars (id and date only)"
  on public.calendar_sources for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Remove your own calendars"
  on public.calendar_sources for delete to authenticated
  using (user_id = (select auth.uid()));


-- At most 3 calendars per person. The lock makes two saves at the same
-- moment wait for each other, so they can't both slip under the limit.
create function public.calendar_sources_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('calendar_sources:' || new.user_id::text, 0));
  if (select count(*) from public.calendar_sources where user_id = new.user_id) >= 3 then
    raise exception 'You can connect up to 3 calendars.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger calendar_sources_limit
  before insert on public.calendar_sources
  for each row execute function public.calendar_sources_limit();
