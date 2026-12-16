-- Calendars for analysis: up to 5 per person (was 3).
-- Same check as *_calendar_sources.sql, only the number changes.
-- "create or replace" keeps the trigger pointing at it.

create or replace function public.calendar_sources_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('calendar_sources:' || new.user_id::text, 0));
  if (select count(*) from public.calendar_sources where user_id = new.user_id) >= 5 then
    raise exception 'You can connect up to 5 calendars.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
