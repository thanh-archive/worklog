# Worklog — spec

A focus tracker for work and learning. Pick a project (or let Explore pick a question), set a goal, run the timer, write what you produced, and watch your calendar fill in.

Status: v1, Nov 22, 2026. All rules below are confirmed.

---

## 1. Screens

Source of truth for layout and copy: the Design canvas **Worklog — type scale** (https://claude.ai/artifact/PJ8YAS6VNtS3PtWgfJTjfN). Where this spec and the canvas disagree on wording or layout, the canvas wins.

| Screen | Artboard | What it does |
|---|---|---|
| Home | Main | Today's date, 6-month activity calendar, 4 stats, Projects list with Explore pinned first, + New project |
| Surprise me | Surprise | One random question; Shuffle, or Start session on this |
| Track | Track-Goal, Track-Running | Goal step (postcard-size text), then live timer with Pause and Stop; drifting color blobs |
| Finish | Finish | Goal, Hit / Partly / Missed, "What did you produce?" |
| Saved | Saved | Time counts up, calendar slides in, today's square fills |
| Recap | Recap | Session stats, output, this week's hours, achievements |
| Log | Log | Every session by day; detail panel on the right |
| First day | First-Day | Empty calendar; create a project; connect Obsidian (optional) |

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
| time_zone | text | e.g. `America/New_York`. Decides when a day starts |
| github_repo | text, nullable | e.g. `thanh-archive/vault`. Empty until they connect |
| github_installation_id | bigint, nullable | From the GitHub App install |
| questions_path | text | Default `Questions.md` |

### projects
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| name | text | Up to 60 characters |
| finished_at | timestamptz, nullable | Empty = active. Ticking ✓ sets it |

### questions
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| text | text | The question itself |
| topic | text | The heading it sits under (Finance, VC…) |
| times_shown | int | +1 each time Surprise me shows it |
| last_shown_at | timestamptz, nullable | |
| archived_at | timestamptz, nullable | Empty = live. Removed from the note → archived, never deleted |

### sessions
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| project_id | uuid, nullable | Set for project sessions |
| question_id | uuid, nullable | Set for Explore sessions. Exactly one of project_id / question_id is set |
| goal | text, nullable | |
| started_at | timestamptz | |
| ended_at | timestamptz, nullable | Empty while running |
| last_ping_at | timestamptz | Updated every 60 seconds while the tab is open |
| paused_at | timestamptz, nullable | Set while paused |
| paused_seconds | int | Total paused time |
| outcome | text, nullable | `hit`, `partly` or `missed` |
| output | text, nullable | "What did you produce?" |
| end_reason | text, nullable | `stopped` or `tab_closed` |

### sync_runs
| Column | Type | Notes |
|---|---|---|
| user_id | uuid | |
| finished_at | timestamptz | |
| status | text | `ok`, `no_change`, `stopped_big_change`, `failed` |
| file_hash | text | Fingerprint of the note, to skip unchanged syncs |
| added, updated, archived | int | Counts for the "Synced Tuesday · 2 added" line |
| error | text, nullable | |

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
- **Close tab = end session:** the app pings every 60 seconds. A job runs every 5 minutes and ends any session with no ping for 3 minutes: `ended_at = last_ping_at`, `end_reason = tab_closed`, no output.
- **Outcome labels:** Hit, Partly, Missed.

### Projects
- Up to **10 active** projects. "+ New project" is disabled at 10.
- Ticking ✓ marks a project finished. Finished projects leave Home but stay in the Log. They can't be reopened.
- **Explore** is not a project and uses no slot.

### Surprise me
- Picks from live (not archived) questions.
- Skips any question shown in the last 24 hours.
- Weights: never shown = 3, shown before = 1. (10 new + 8 shown → each new one has a 3/38 chance.)
- Showing a question adds 1 to `times_shown`. Starting a session fills the goal box with the question text; you can edit it.

### Question sync (Obsidian → GitHub → app)
1. Obsidian Git pushes the vault to GitHub every 60 minutes.
2. A scheduled job runs **every 2 days**, plus a **Sync now** button.
3. It downloads `questions_path`. If the fingerprint matches the last run, it stops (no AI cost).
4. Otherwise it sends the note and the current question list to a small AI model, which returns one instruction per question: **keep, update, add, archive**. Rewording counts as *update*, so history stays. Links in the note are ignored in v1; they stay in Obsidian. (A `question_links` table can be added later without changing anything else.)
5. The app checks the answer before writing:
   - The AI can never delete, only archive.
   - If one run wants to archive **more than 30%** of live questions, it stops and logs `stopped_big_change`.
6. Every run writes a `sync_runs` row. Home shows one line: "Synced Tuesday · 2 added, 1 updated".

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
| Question sync | GitHub App (read-only, one repo) + Anthropic API (small Haiku model) |
| Checks | GitHub Actions (type check + tests on every push) |

Secrets (Supabase keys, GitHub App key, Anthropic key) live in Vercel and Supabase settings, never in the code.
