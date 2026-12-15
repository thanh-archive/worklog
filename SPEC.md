# Worklog — spec

A focus tracker for work and learning. Pick a project (or let Explore pick a question), set a goal, run the timer, write what you produced, and watch your calendar fill in.

Status: v1, Nov 22, 2026. All rules below are confirmed.

---

## 1. Screens

Source of truth for layout and copy: the Design canvas **Worklog — type scale** (https://claude.ai/artifact/PJ8YAS6VNtS3PtWgfJTjfN). Where this spec and the canvas disagree on wording or layout, the canvas wins.

| Screen | Artboard | What it does |
|---|---|---|
| Home | Home | Today's date, 6-month activity calendar, 4 stats, Projects list with Explore pinned first (ⓘ explains Explore), + New project; your initial (top right) opens Settings |
| Surprise me | Surprise | One random question; Shuffle, or Start session on this |
| Track | Track-Goal, Track-Running | Goal step (postcard-size text), then live timer with Pause and Stop; drifting color blobs |
| Finish | Finish | Goal, Hit / Partly / Missed, "What did you produce?" |
| Saved | Saved | Time counts up, calendar slides in, today's square fills |
| Recap | Recap | Session stats, output, this week's hours, achievements |
| Log | Log | Every session by day; detail panel on the right |
| First day | First-Day | Empty calendar; create a project; start your first session |
| Settings | Settings | Account (Sign out), time zone, calendar feed, Explore sync (admin only), how to delete your account |

Flow: Home → (project → Track) or (Explore → Surprise me → Track) → Stop → Finish → Saved → Recap → Home.

---

## 2. Data model

Database: Postgres (Supabase). Every table has `id` (uuid) and `created_at`. Every row belongs to one user, and row-level security makes sure a user can only read and write their own rows.

### users
| Column | Type | Notes |
|---|---|---|
| id | uuid | Same id as the Google sign-in account |
| email | text | From Google |
| display_name | text | From Google |
| time_zone | text, nullable | e.g. `America/New_York`. Decides when a day starts. Empty until the first sign-in saves the browser's zone; changeable in Settings |

### projects
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| name | text | Up to 60 characters |
| finished_at | timestamptz, nullable | Empty = active. Ticking ✓ sets it |

### questions
One shared list for everyone. Anyone signed in can read it; only the question sync writes it.

| Column | Type | Notes |
|---|---|---|
| text | text | The question itself |
| topic | text | The heading it sits under (Finance, VC…) |
| archived_at | timestamptz, nullable | Empty = live. Removed from the note → archived, never deleted |

### question_views
Each person's own counts for the shared questions.

| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| question_id | uuid | One row per person and question |
| times_shown | int | +1 each time Surprise me shows it to this person |
| last_shown_at | timestamptz, nullable | |

### sessions
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| project_id | uuid, nullable | Set for project sessions |
| question_id | uuid, nullable | Set for Explore sessions (a shared question). Exactly one of project_id / question_id is set |
| goal | text, nullable | |
| started_at | timestamptz | |
| ended_at | timestamptz, nullable | Empty while running |
| last_ping_at | timestamptz | Updated every 60 seconds while the tab is open |
| paused_at | timestamptz, nullable | Set while paused |
| paused_seconds | int | Total paused time |
| outcome | text, nullable | `hit`, `partly` or `missed` |
| output | text, nullable | "What did you produce?" |
| end_reason | text, nullable | `stopped` (Stop pressed), `tab_closed` (ended as the tab closed) or `timeout` (no ping for 3 hours) |

### sync_runs
The log of the shared question sync. Read by the server only.

| Column | Type | Notes |
|---|---|---|
| user_id | uuid, nullable | Who pressed Sync now. Empty for the scheduled sync |
| finished_at | timestamptz | |
| status | text | `ok`, `no_change`, `stopped_big_change`, `failed` |
| file_hash | text | Fingerprint of the note, to skip unchanged syncs |
| added, updated, archived | int | Counts for the "Synced Tuesday · 2 added" line |
| error | text, nullable | |

### calendar_feeds
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | One feed per person |
| token | text | 64 random hex characters, made on the server. The only key to the feed. Never readable directly |
| google | boolean | Pressed "Add to Google Calendar" (Settings shows "Showing in Google Calendar") |
| replaced_at | timestamptz, nullable | Last "Stop showing" |

**Rule:** store raw facts only. Hours, streaks, totals and achievements are always calculated from `sessions`, never stored.

---

## 3. Rules

### Time and days
- **A day** starts at midnight in the user's `time_zone`.
- **Session length** = `ended_at − started_at − paused_seconds`.
- **Midnight-crossing sessions** count on the day they started.
- **Display:** hours as the unit everywhere (`12.5h`); a session's time as `h:mm:ss`.

### Streak
- A day counts toward the streak when it has **at least one session of 30 minutes or more**. Paused time does not count.
- **Current streak:** count back day by day until a day that doesn't count. If today doesn't count *yet*, start from yesterday, so the streak doesn't drop to 0 every morning.

### Sessions
- Goal is optional.
- **Pause:** sets `paused_at`. Resume adds the paused time to `paused_seconds`.
- **Close tab = end session:** while a session is open (running or paused) the app pings every 60 seconds. As the tab closes it tries to end the session at once (`end_reason = tab_closed`). The backup: a job runs every 5 minutes and ends any session with no ping for 3 hours: `ended_at = last_ping_at`, paused time up to the last ping added, `end_reason = timeout`, no output. A ping that arrives over 3 hours late ends the session the same way. The window is long because browsers suspend hidden tabs (Safari after 8 minutes), which stops the pings while the person is still working; coming back to the tab pings at once and the session carries on. Laptop sleep under 3 hours counts as session time.
- **Ended on its own:** if the app finds the session already ended (laptop slept), it opens Finish for it with a short note, so you can still add an outcome and output.
- **Outcome labels:** Hit, Partly, Missed.

### Projects
- Up to **10 active** projects. "+ New project" is disabled at 10.
- Ticking ✓ marks a project finished. Finished projects leave Home but stay in the Log. They can't be reopened.
- **Explore** is not a project and uses no slot.

### Surprise me
- Picks from the shared list of live (not archived) questions.
- Skips any question shown in the last 24 hours.
- Weights use **your own** counts: never shown to you = 3, shown before = 1. (10 new + 8 shown → each new one has a 3/38 chance.)
- Showing a question adds 1 to your `times_shown` (`question_views`). Starting a session fills the goal box with the question text; you can edit it.
- Home's ⓘ next to Explore explains it and how to suggest a question (email).

### Question sync (Obsidian → GitHub → app)
One note, one shared list: the admin's vault feeds Explore for everyone.

1. Obsidian Git pushes the vault to GitHub every 60 minutes.
2. A scheduled job runs **every 2 days**, plus a **Sync now** button in Settings for the admin only (thanhhoang.works@gmail.com), checked on the server.
3. It reads the repo, file path and GitHub App installation from server secrets, and downloads the note. If the fingerprint matches the last successful run, it stops (no AI cost).
4. Otherwise it sends the note and the current question list to a small AI model, which returns one instruction per question: **keep, update, add, archive**. Rewording counts as *update*, so history stays. Links in the note are ignored in v1; they stay in Obsidian. (A `question_links` table can be added later without changing anything else.)
5. The app checks the answer before writing:
   - The AI can never delete, only archive.
   - If one run wants to archive **more than 30%** of live questions, it stops and logs `stopped_big_change`.
6. Every run writes a `sync_runs` row. Settings (admin only) shows one line: "Last synced 2 hours ago · 3 added, 1 archived".

### Calendar feed
- Settings → **Add to Google Calendar** makes your feed (if needed) and opens Google Calendar's subscribe page for it. **Use Apple Calendar or Outlook?** shows the link with a Copy button.
- The feed lives at `/cal/<token>.ics` on the app's own domain. It lists **your finished sessions only**: title = goal (or the project, or "Explore"), description = outcome and output, start and end times in UTC, one stable ID per session.
- **Stop showing** replaces the token, so every old link returns nothing.
- Calendar apps can't sign in, so the long random token is the only key. Anyone with the link can see those sessions (Privacy says so).

### Achievements (Recap) — v1
- **Nth-longest session** on this project, shown when it's in the top 3.
- **Streak** length, and "longest since …" when it's a record.
- **Nth session this week** on this project, with total time.

Calculated when Recap opens. No stored achievement data.

---

## 4. Style

Locked: **"Apple calm"**, the style on the "Worklog — type scale" page. All values live in `tokens.css`. Screens never hard-code a color, size or font; they use the token.

---

## 5. Stack

| Part | Tool |
|---|---|
| App | React + TypeScript + Vite |
| Hosting | Vercel (deploys on every push; preview link for every branch) |
| Database + sign-in | Supabase (Postgres, Google sign-in, row-level security, scheduled jobs) |
| Question sync | GitHub App (read-only, one repo) + Anthropic API (small Haiku model), in a Supabase Edge Function |
| Calendar feed | Supabase Edge Function, served at `/cal/<token>.ics` through a Vercel rewrite |
| Checks | GitHub Actions (type check + tests on every push) |

Secrets (Supabase keys, GitHub App key, Anthropic key) live in Vercel and Supabase settings, never in the code.
