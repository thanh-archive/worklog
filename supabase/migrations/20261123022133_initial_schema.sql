-- Worklog: first schema, from SPEC.md section 2 (Data model).
--
-- Rule from SPEC.md: store raw facts only. Hours, streaks, totals and
-- achievements are always calculated from `sessions`, never stored.
--
-- Every table turns on row-level security (RLS): a signed-in person can only
-- see and change rows whose user_id is their own. People who are not signed
-- in can see nothing.


-- ---------------------------------------------------------------------------
-- users: the extra fields for each account.
-- The account itself (Google sign-in) lives in Supabase's auth.users; this
-- row shares its id and is deleted with it.
-- ---------------------------------------------------------------------------
create table public.users (
  id                     uuid primary key references auth.users (id) on delete cascade,
  email                  text,
  display_name           text,
  time_zone              text not null default 'UTC',   -- e.g. America/New_York. Decides when a day starts.
  github_repo            text,                          -- e.g. thanh-archive/vault. Empty until connected.
  github_installation_id bigint,                        -- From the GitHub App install.
  questions_path         text not null default 'Questions.md',
  created_at             timestamptz not null default now()
);

alter table public.users enable row level security;

create policy "Read own user row" on public.users
  for select to authenticated
  using (id = (select auth.uid()));

create policy "Update own user row" on public.users
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- The app may change only these columns. The GitHub columns are written by
-- the server after a real GitHub App install, so nobody can point their
-- account at someone else's repo.
grant select on public.users to authenticated;
revoke update on public.users from anon, authenticated;
grant update (display_name, time_zone, questions_path) on public.users to authenticated;


-- Create the users row automatically when someone signs up.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ---------------------------------------------------------------------------
-- projects: what someone is working on. Up to 10 active at a time.
-- finished_at empty = active. Ticking ✓ sets it, and it can't be undone.
-- ---------------------------------------------------------------------------
create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.users (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 60),
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (id, user_id)  -- lets sessions check a project belongs to the same person
);

create index projects_user_id_idx on public.projects (user_id);

alter table public.projects enable row level security;

create policy "Read own projects" on public.projects
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Add own projects" on public.projects
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Update own projects" on public.projects
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- No delete: finished projects stay in the Log.
grant select, insert, update on public.projects to authenticated;


-- The two project rules from SPEC.md: at most 10 active, and no reopening.
-- This counts rows when needed; it doesn't store a count.
create function public.check_project_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.finished_at is null then
    -- One person's adds wait for each other, so two quick adds can't make 11.
    perform pg_advisory_xact_lock(hashtext(new.user_id::text));
    if (select count(*) from public.projects
        where user_id = new.user_id and finished_at is null) >= 10 then
      raise exception 'You can have up to 10 active projects.'
        using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.finished_at is not null
     and new.finished_at is distinct from old.finished_at then
    raise exception 'A finished project can''t be reopened.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger projects_rules
  before insert or update on public.projects
  for each row execute function public.check_project_rules();


-- ---------------------------------------------------------------------------
-- questions: Explore items, copied from the Obsidian note by the sync job.
-- archived_at empty = live. Removed from the note → archived, never deleted.
-- ---------------------------------------------------------------------------
create table public.questions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.users (id) on delete cascade,
  text          text not null,
  topic         text not null,                       -- the heading it sits under
  times_shown   int not null default 0 check (times_shown >= 0),
  last_shown_at timestamptz,
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (id, user_id)
);

create index questions_user_id_idx on public.questions (user_id);

alter table public.questions enable row level security;

create policy "Read own questions" on public.questions
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Update own questions" on public.questions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Adding, rewording and archiving questions is the sync job's work (server
-- side). The app may only record that a question was shown.
grant select on public.questions to authenticated;
revoke update on public.questions from anon, authenticated;
grant update (times_shown, last_shown_at) on public.questions to authenticated;


-- Surprise me calls this when it shows a question: +1 to times_shown.
-- Runs as the signed-in person, so RLS still applies.
create function public.mark_question_shown(p_question_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.questions
  set times_shown = times_shown + 1,
      last_shown_at = now()
  where id = p_question_id;
$$;

revoke execute on function public.mark_question_shown(uuid) from public, anon;
grant execute on function public.mark_question_shown(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- sessions: one row per timer run. The only source for hours and streaks.
-- Length = ended_at − started_at − paused_seconds.
-- ---------------------------------------------------------------------------
create table public.sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references public.users (id) on delete cascade,
  project_id     uuid,
  question_id    uuid,
  goal           text,
  started_at     timestamptz not null default now(),
  ended_at       timestamptz,                         -- empty while running
  last_ping_at   timestamptz not null default now(),  -- updated every 60 s while the tab is open
  paused_at      timestamptz,                         -- set while paused
  paused_seconds int not null default 0 check (paused_seconds >= 0),
  outcome        text check (outcome in ('hit', 'partly', 'missed')),
  output         text,
  end_reason     text check (end_reason in ('stopped', 'tab_closed')),
  created_at     timestamptz not null default now(),

  -- Exactly one of project_id / question_id is set.
  constraint sessions_project_or_question check (num_nonnulls(project_id, question_id) = 1),
  constraint sessions_end_after_start check (ended_at is null or ended_at >= started_at),

  -- The project or question must belong to the same person.
  foreign key (project_id, user_id) references public.projects (id, user_id),
  foreign key (question_id, user_id) references public.questions (id, user_id)
);

create index sessions_user_started_idx on public.sessions (user_id, started_at desc);
create index sessions_project_idx on public.sessions (project_id);
create index sessions_question_idx on public.sessions (question_id);

-- One running timer per person.
create unique index sessions_one_running_idx on public.sessions (user_id) where ended_at is null;

alter table public.sessions enable row level security;

create policy "Read own sessions" on public.sessions
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Add own sessions" on public.sessions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Update own sessions" on public.sessions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Delete own sessions" on public.sessions
  for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.sessions to authenticated;


-- ---------------------------------------------------------------------------
-- sync_runs: one row per question sync, for the "Synced Tuesday · 2 added" line.
-- Written by the sync job (server side); the app only reads it.
-- ---------------------------------------------------------------------------
create table public.sync_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  finished_at timestamptz not null default now(),
  status      text not null check (status in ('ok', 'no_change', 'stopped_big_change', 'failed')),
  file_hash   text,                       -- empty when the note couldn't be downloaded
  added       int not null default 0 check (added >= 0),
  updated     int not null default 0 check (updated >= 0),
  archived    int not null default 0 check (archived >= 0),
  error       text,
  created_at  timestamptz not null default now()
);

create index sync_runs_user_finished_idx on public.sync_runs (user_id, finished_at desc);

alter table public.sync_runs enable row level security;

create policy "Read own sync runs" on public.sync_runs
  for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.sync_runs to authenticated;
