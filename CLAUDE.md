# Worklog

A focus tracker web app. React + TypeScript + Vite.

## Read these first, every session

1. **SPEC.md**: product rules and data model.
2. **tokens.css**: design tokens (fonts, colors, spacing, blob palettes).
3. **design/*.html**: the screens. Design-component files (HTML + CSS with
   `{{ }}` template syntax and a small logic class at the bottom). Use them
   for exact layout, text and styles. **Their wording wins over SPEC.md.**

Never delete or overwrite SPEC.md, tokens.css or anything in design/.

## Known issue

The root `tokens.css` is currently a copy of SPEC.md, not CSS. Until the real
file is restored, the working tokens live in `src/styles/tokens.css` (values
copied from the Track designs). When the real tokens.css comes back, merge the
two into one source and update this note.

## Working with the user

The user is learning. Explain each command in one plain line before running it.

## Conventions

- Components never hard-code a color, size or font; use a CSS variable from
  the tokens.
- Screens live in `src/screens/`, one `.tsx` + `.css` each. Shared pieces
  (header, blobs, calendar, bars) live in `src/components/`.
- **All real reads and writes go through `src/data.ts`** (Supabase). Screens
  never call Supabase; they use `useStore()` (`src/useStore.ts`), and
  `src/store.tsx` calls data.ts. Writes are optimistic, run in order, and on
  failure show an error and reload.
- `src/fakeData.ts` is dev-only **demo mode** (dev switch: Real | Demo). Real
  builds don't include it.
- Days follow `users.time_zone` (saved from the browser on first sign-in);
  `setTimeZone()` in stats.ts. Never use `Date#getDate()`/`setHours()` for
  day math: use stats.ts helpers.
- Hours, streaks and achievements are calculated in `src/lib/stats.ts` and
  `src/lib/achievements.ts` (Recap), never stored (SPEC.md rule).
  Achievements count sessions up to the one on screen; "this week" there is
  Monday–Sunday. Demo link with all three: `/recap/recent5`.
- The database schema lives in `supabase/migrations/` (one SQL file per
  change, never edit one that's been pushed: add a new one). Every table has
  row-level security: people only see their own rows. The app doesn't talk
  to the database yet.
- Sign-in: Google's own button (Google Identity Services, `src/lib/googleSignIn.ts`)
  gives an ID token; `signInWithIdToken` hands it to Supabase Auth, so Google
  says "to continue to Worklog". If Google's script is blocked, SignIn falls
  back to the old redirect through Supabase. The OAuth client's Authorized
  JavaScript origins must list every site it runs on. One client in `src/lib/supabase.ts`
  (settings in `.env.local`, see `.env.example`); `src/auth.tsx` +
  `useAuth()` know who is signed in. The app's routes sit inside
  `<AppGate>` in `src/App.tsx`; `/privacy` and `/signin` are outside it.
- Without signing in (`useStore().guest`): new visitors go straight into the
  app and everything is kept in localStorage by `src/lib/guest.ts`, which has
  the same function names as data.ts so the store can use either. A browser
  that has signed in before shows the sign-in screen first (AppGate).
  "Sign in" is hidden while a session runs and on Finish. Guests have no
  Settings, Analyze or Replay.
- On sign-in the store's `arrive()` copies the browser's work into the
  account (`planMove` in `src/lib/guestMove.ts`, `moveGuestWork` in data.ts):
  same-named projects become one; over 10 active → `ChooseProjects`. The
  browser's copy is cleared only after everything has arrived, and copying
  again is safe. `count_from_first_session()` moves users.created_at back so
  Charts reaches sessions older than the account.
- Wording the user chose after the designs (don't change it back): Saved has
  no "Session saved" and says "You’ve worked a total of 12m today"; First-Day
  says "Get started"; the calendar has no Less/More legend; the analysis has no
  "Written by Claude from…" footer. The big text on Track, Finish and Saved
  ends `--space-bottom` above the window's edge. Time under an
  hour shows as minutes; bar charts are at least 1 hour tall.

## Status

- Built (fake data): Home, First-Day, Track (goal + running), Finish, Saved,
  Recap, Surprise, Log. Routes are in `src/App.tsx`.
- First-Day shows on Home while there are no sessions.
- `/privacy` is public: it must stay visible when signed out. Keep it
  outside `<AppGate>`.
- Dev-only switch (bottom-left, `npm run dev` only) flips between your real
  data and demo data.
- Database: tables created on the Supabase project (users, projects,
  questions, sessions, sync_runs) by the first migration.
- Real data: projects, sessions, questions (read + times shown), sync_runs
  (read). Stop saves ended_at; Save adds outcome/output; Discard deletes.
- Heartbeat: the store pings `ping_session` every 60 s while a session is
  open; tab close calls `end_my_session` (keepalive fetch); pg_cron runs
  `end_stale_sessions()` every 5 min, ending sessions silent for 3 hours
  (not minutes: Safari suspends hidden tabs after 8 min, so pings stop
  while the person works). end_reason: stopped | tab_closed | timeout.
  A session ended by the database opens Finish with a note.
- Database tests (`supabase/tests/`) run the real migrations in PGlite.
- Explore questions are one shared list (`questions`, read-only; visitors
  who aren't signed in can read the live ones); each person's times shown live in `question_views`.
  Only the sync writes questions: Edge Function `sync-questions` (Deno;
  type-check with `deno check` inside its folder). Safe-changes logic is
  `sync-questions/plan.ts` (pure, tested); `apply_question_sync` never
  deletes and stops above 30% archived. pg_cron runs
  `queue_question_syncs()` every 2 days (URL + key in Supabase Vault).
  Sync now is admin-only (`src/lib/admin.ts`), checked again on the server.
- Function secrets (Supabase, never in code): GITHUB_APP_ID,
  GITHUB_APP_PRIVATE_KEY, GITHUB_INSTALLATION_ID, GITHUB_REPO,
  GITHUB_QUESTIONS_PATH, ANTHROPIC_API_KEY, SYNC_CRON_SECRET.
- Settings (`/settings`, design/Settings.html): account + Sign out, time
  zone, calendar feed, admin-only Explore sync, and a footer with Contact
  developer (`components/ContactDeveloper.tsx`, copies the email;
  design/Contact-Developer.html) + Privacy. The header's initial
  (`AvatarLink`) opens it.
- Calendar feed: `/cal/<token>.ics` → Edge Function `calendar-feed`
  (vercel.json rewrite before the SPA catch-all; vite.config.ts proxies it
  in dev). Tokens live in `calendar_feeds`, made/replaced only by SQL
  functions; `calendar_feed_sessions(token)` (service role) returns only
  the owner's finished sessions. The file is built by `calendar-feed/ics.ts`.
- Log edit/delete: rules in `src/lib/sessionEdit.ts` (tested) and again
  in the database (`check_session_update`): running sessions can't be
  edited or deleted; end after start, not in the future; changing times
  resets paused time. Delete sets `deleted_at` (Undo clears it, 6 s);
  every read skips deleted sessions; `purge_deleted_sessions()` runs daily
  and removes them after 30 days.
- Window sizes: designed for desktop windows 800–1920px wide, 600px+ tall.
  Big type uses clamp() tokens (60–100% of the design size, full at 1440
  wide; `src/lib/viewport.ts` mirrors that for the goal box). Calendars
  show as many whole weeks as fit (`HeatCalendar fit`). Phones and
  tablets (any width) and windows under 800px get `BestOnDesktop` instead of
  the routes (`DesktopOnly` in App.tsx), except /privacy. There is no way
  past it, on purpose. The store sits
  above it, so a running session and its heartbeat carry on.
- Charts (`/charts`, design/charts/): Time and Projects tabs, periods
  W / M / 6M / Y like Apple Health. Tab, period and steps back live in the
  address (`?view=projects&period=M&back=1`). All period math (boundaries,
  bars, "at this point last month" comparisons) is in `src/lib/periods.ts`
  (pure, tested). ‹ stops at the period holding `users.created_at`
  (`account.createdAt`).
- Analyze (Charts, design/charts/Charts-Time-Analysis.html): one analysis
  per period, kept across tabs; a new period or Hide shows the button
  again. Edge Function `analyze-period` (user JWT; secret
  ANTHROPIC_API_KEY; model claude-sonnet-5-5). Every number comes from
  `_shared/analysis-input.ts` (pure, tested; its period math must match
  periods.ts, a test checks). The prompt is `analyze-period/prompt.ts`,
  word for word. The input is plain English under short headings, never
  JSON or code names (a test checks); "lately" = the 8 weeks to the
  period's end; groups under 5 sessions are dropped. The reply is
  headline, summary, made, 3 patterns, try; the previous period's try is
  shown to Claude. The answer streams as lines of JSON: progress events
  (sessions, calendar, patterns done; writing parts 0–7, counted from
  Claude's streamed reply with partial-json in `parts.ts`), then
  {result} or {error}. The app's checklist (`src/lib/analysisProgress.ts`)
  moves only on those events, never on a timer. When the sessions match
  the saved analysis's `sessions_hash`, events are held back until the
  cache is checked, so a saved review shows without the checklist.
  `period_analyses` caches one result per period, keyed by
  a hash of everything Claude is shown; `claim_analysis_call` allows 20
  Claude calls per person per 24 hours. Both tables: service role only.
  Logic in `analyze-period/handler.ts` (tested with fakes); index.ts wires
  the database, calendars and Claude.
- Work type: `sessions.work_type` (writing | building | reading | planning |
  admin | other) is set by Edge Function `classify-session` (one
  claude-haiku-5-5 call from goal + output; logic in `classify.ts`, tested),
  which the app calls without waiting after Save and after an edit. A failed
  call leaves it empty. The service role may update only that column.
  `scripts/backfill-work-types.mjs` fills old sessions (needs the CLI
  logged in; reads the service role key itself).
- Calendars for analysis (Settings → "Use my calendar in analysis"): up to 5
  secret iCal links in `calendar_sources`. The app sees only id and
  created_at (never url) and can delete its own rows; only the service role
  reads url. Links are saved only by Edge Function `save-calendar` (actions
  save / status), after `_shared/calendar.ts` checks them: https (webcal →
  https), hosts calendar.google.com, outlook.office365.com,
  outlook.live.com, *.icloud.com, redirects re-checked hop by hop, 10 s and
  5 MB per link, must parse as VCALENDAR. `getEvents(userId, from, to)`
  there returns timed events with repeats expanded (ical.js), plus the ids
  of links that failed. ical.js: `npm:` import via the function's deno.json,
  devDependency for Vitest.
- Time fields: `toLocalInput` / `fromLocalInput` in stats.ts use the
  user's time zone, never the browser's.

## Commands

- `npm run dev`: start the local dev server
- `npm run build`: type-check and build
- `npm run lint`: lint
- `npm test`: run the tests (Vitest; files end in `.test.ts`)
- CI (`.github/workflows/ci.yml`) runs install, lint, test, build on every
  pull request and every push to main. Keep all four passing.
- `npx supabase migration new <name>`: create an empty migration file
- `npx supabase db push --remote`: apply new migrations to the Supabase
  project (needs `npx supabase login` + `link` once, in a real terminal;
  without `--remote` it targets a local Docker database)
