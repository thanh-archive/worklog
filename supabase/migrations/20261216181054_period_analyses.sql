-- Charts → Analyze: saved analyses and the daily limit.
--
-- period_analyses: one saved analysis per person, period type and period
-- start. input_hash is a hash of everything Claude was shown; when it no
-- longer matches (a session was added or edited), analyze-period writes a
-- new one and replaces the row.
--
-- analysis_calls: one row per call to Claude, for the limit of 20 per
-- person per 24 hours (claim_analysis_call).
--
-- Only the Edge Function (service role) touches either table. The app gets
-- analyses through the function, never from the tables.

create table public.period_analyses (
  user_id      uuid not null references public.users (id) on delete cascade,
  period_type  text not null check (period_type in ('W', 'M', '6M', 'Y')),
  period_start timestamptz not null,
  input_hash   text not null,
  result       jsonb not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, period_type, period_start)
);

alter table public.period_analyses enable row level security;
revoke all on public.period_analyses from anon, authenticated;
grant select, insert, update, delete on public.period_analyses to service_role;

create table public.analysis_calls (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index analysis_calls_user_idx on public.analysis_calls (user_id, created_at);

alter table public.analysis_calls enable row level security;
revoke all on public.analysis_calls from anon, authenticated;
grant select, insert, delete on public.analysis_calls to service_role;

-- Counts a call to Claude for this person, unless they've already made
-- p_limit in the last 24 hours (then false, nothing counted). The lock makes
-- two requests at the same moment take turns. Rows older than a day are
-- cleared on the way.
create function public.claim_analysis_call(p_user uuid, p_limit int default 20)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('analysis_calls:' || p_user::text, 0));
  delete from public.analysis_calls where user_id = p_user and created_at < now() - interval '1 day';
  if (select count(*) from public.analysis_calls where user_id = p_user) >= p_limit then
    return false;
  end if;
  insert into public.analysis_calls (user_id) values (p_user);
  return true;
end;
$$;

revoke execute on function public.claim_analysis_call(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_analysis_call(uuid, int) to service_role;
