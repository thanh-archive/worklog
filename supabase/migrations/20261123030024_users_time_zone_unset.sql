-- users.time_zone starts empty instead of 'UTC', so the app can tell
-- "not set yet" apart from someone who really lives in UTC. On first
-- sign-in the app saves the browser's time zone (e.g. America/New_York).
-- SPEC.md: a day starts at midnight in this zone.

alter table public.users
  alter column time_zone drop not null,
  alter column time_zone drop default;

-- Rows made before this change got 'UTC' automatically. Clear them so the
-- app saves the real zone on the next sign-in.
update public.users set time_zone = null where time_zone = 'UTC';
