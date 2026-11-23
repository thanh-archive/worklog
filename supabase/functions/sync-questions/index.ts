// sync-questions: copies the questions in the shared Obsidian note (read from
// GitHub) into the shared questions table. SPEC.md §3 "Question sync".
//
// Who can run it:
//   - "Sync now" in Settings: only the admin (ADMIN_EMAIL), checked here
//     from their sign-in token, not just hidden in the app
//   - the scheduler (queue_question_syncs, every 2 days): sends the shared
//     key SYNC_CRON_SECRET
// The admin can also ask for { "action": "status" }: the last sync, for
// Settings. Nobody else can read the sync log.
//
// One run:
//   1. GitHub: installation token → read GITHUB_QUESTIONS_PATH from
//      GITHUB_REPO
//   2. stop ('no_change') if the note's fingerprint matches the last
//      successful sync: no AI call, no cost
//   3. split the note into lines (plan.ts): lines the sync has handled
//      before keep their clean question; only new or edited lines go to
//      Claude Haiku 5.5, which turns each into a clean question, marks it
//      a duplicate, or skips it
//   4. buildPlan (plan.ts) keeps only safe changes (no deletes, known ids;
//      a question is archived only when none of its lines are left)
//   5. apply_question_sync writes them in one transaction, stops above 30%
//      archived, and logs the run in sync_runs
// The note itself is only ever read, never changed.
// Failures are logged in sync_runs too, with a short reason.
//
// Secrets: GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_INSTALLATION_ID,
// GITHUB_REPO ("owner/name"), GITHUB_QUESTIONS_PATH (default Questions.md),
// ANTHROPIC_API_KEY, SYNC_CRON_SECRET, optional ADMIN_EMAIL (plus
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY, which Supabase provides).
import Anthropic from "npm:@anthropic-ai/sdk@1.12.0";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk@1.12.0/helpers/zod";
import { z } from "npm:zod@4.6.7";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { appJwt, installationToken, readFile } from "../_shared/github.ts";
import { adminClient, CORS, env, json, sameSecret, signedInUser } from "../_shared/http.ts";
import {
  buildPlan, fingerprint, parseNote, splitLines,
  type AiHeading, type AiLine, type KnownLine, type LiveQuestion, type Split,
} from "./plan.ts";

const MODEL = "claude-haiku-5-5";
const MAX_NOTE_CHARS = 300_000; // a very large note is refused rather than cut
const SYNC_NOW_COOLDOWN_MS = 60_000; // "Sync now" at most once a minute
const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") ?? "thanhhoang.works@gmail.com").toLowerCase();

type Result =
  | { status: "ok"; added: number; updated: number; archived: number }
  | { status: "no_change" }
  | { status: "stopped_big_change"; message: string }
  | { status: "failed"; message: string }
  | { status: "too_soon" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  try {
    const admin = adminClient();

    const cronKey = req.headers.get("x-sync-secret");
    if (cronKey !== null) {
      if (!sameSecret(cronKey, env("SYNC_CRON_SECRET"))) return json({ error: "Wrong key." }, 401);
      return json(await sync(admin, null));
    }

    // Everything else is the admin only.
    const user = await signedInUser(req, admin);
    if (!user) return json({ error: "Sign in first." }, 401);
    if (user.email !== ADMIN_EMAIL) return json({ error: "Only the admin can sync questions." }, 403);

    const body = await req.json().catch(() => ({}));
    if (body?.action === "status") return json(await status(admin));
    return json(await sync(admin, user.id));
  } catch (e) {
    console.error(e);
    return json({ status: "failed", message: "The sync couldn't start. Try again later." }, 500);
  }
});

// The last sync for Settings: the last successful one, and the newest run
// if it failed or stopped.
async function status(admin: SupabaseClient) {
  const [{ data: ok, error: e1 }, { data: latest, error: e2 }] = await Promise.all([
    admin.from("sync_runs").select("finished_at, added, updated, archived")
      .in("status", ["ok", "no_change"]).order("finished_at", { ascending: false }).limit(1),
    admin.from("sync_runs").select("finished_at, status, error").order("finished_at", { ascending: false }).limit(1),
  ]);
  if (e1 || e2) {
    // Only the admin gets here, so show the database's own words.
    const message = `Couldn't read the sync log: ${(e1 ?? e2)!.message}`;
    return { lastSync: null, problem: { finished_at: new Date().toISOString(), status: "failed", error: message } };
  }
  const problem = latest?.[0] && (latest[0].status === "failed" || latest[0].status === "stopped_big_change") ? latest[0] : null;
  return { lastSync: ok?.[0] ?? null, problem };
}

async function sync(admin: SupabaseClient, userId: string | null): Promise<Result> {
  if (userId) {
    const { data: last } = await admin
      .from("sync_runs").select("finished_at").order("finished_at", { ascending: false }).limit(1);
    if (last?.[0] && Date.now() - Date.parse(last[0].finished_at) < SYNC_NOW_COOLDOWN_MS) return { status: "too_soon" };
  }

  // Only the admin (Sync now) and the scheduler see these answers, so
  // errors carry the database's own message instead of a generic line.
  let fileHash: string | null = null;
  const log = async (status: "no_change" | "failed", message?: string): Promise<string | null> => {
    const { error } = await admin.from("sync_runs").insert({ user_id: userId, status, file_hash: fileHash, error: message ?? null });
    if (error) console.error("couldn't log the sync run:", error.message);
    return error ? `The run couldn't be logged: ${error.message}` : null;
  };

  try {
    // 1. Read the note.
    const repo = env("GITHUB_REPO");
    const path = Deno.env.get("GITHUB_QUESTIONS_PATH") || "Questions.md";
    const installationId = Number(env("GITHUB_INSTALLATION_ID"));
    const jwt = await appJwt(env("GITHUB_APP_ID"), env("GITHUB_APP_PRIVATE_KEY"));
    const token = await installationToken(jwt, installationId, repo);
    const note = await readFile(token, repo, path);
    if (note.length > MAX_NOTE_CHARS) throw new Error(`${path} is too large to sync (over ${MAX_NOTE_CHARS.toLocaleString("en-US")} characters).`);

    // 2. Unchanged since the last successful sync? Stop here.
    fileHash = await fingerprint(note);
    const { data: lastOk, error: lError } = await admin
      .from("sync_runs").select("file_hash").in("status", ["ok", "no_change"])
      .order("finished_at", { ascending: false }).limit(1);
    if (lError) throw new Error(`Couldn't read the sync log: ${lError.message}`);
    if (lastOk?.[0]?.file_hash === fileHash) {
      const logProblem = await log("no_change");
      if (logProblem) return { status: "failed", message: logProblem };
      return { status: "no_change" };
    }

    // 3. Which lines are new or edited? Only those go to the AI.
    const [{ data: rows, error: qError }, { data: knownRows, error: kError }] = await Promise.all([
      admin.from("questions").select("id, text, topic").is("archived_at", null),
      admin.from("question_lines").select("source_key, source_text, source_heading, question_id"),
    ]);
    if (qError) throw new Error(`Couldn't read the current questions: ${qError.message}`);
    if (kError) throw new Error(`Couldn't read the remembered lines: ${kError.message}`);
    const split = splitLines(parseNote(note), (knownRows ?? []) as KnownLine[], (rows ?? []) as LiveQuestion[]);
    const ai = split.fresh.length || split.headingsToClean.length
      ? await askClaude(split)
      : { headings: [], lines: [] };

    // 4 + 5. Keep only safe changes, then write them (the database applies
    // the 30% stop and logs the run).
    const plan = buildPlan(split, ai);
    const { data: applied, error: aError } = await admin.rpc("apply_question_sync", {
      p_file_hash: fileHash,
      p_new: plan.added,
      p_updates: plan.updates,
      p_archives: plan.archives,
      p_lines: plan.lines,
      p_removed_lines: plan.removedKeys,
      p_user_id: userId,
    });
    if (aError) throw new Error(`Couldn't save the changes: ${aError.message}`);
    if (applied.status === "stopped_big_change") {
      return {
        status: "stopped_big_change",
        message: `This sync wanted to archive ${applied.archive} of ${applied.live} questions, so nothing was changed. Check the note, then sync again.`,
      };
    }
    return { status: "ok", added: applied.added, updated: applied.updated, archived: applied.archived };
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    console.error("sync failed:", message);
    const logProblem = await log("failed", message);
    return { status: "failed", message: logProblem ? `${message} ${logProblem}` : message };
  }
}

// ---------------------------------------------------------------- the AI step

// Flat on purpose: every answer has the same fields, unused ones null.
// buildPlan checks each one; nothing here is trusted as-is.
const Answer = z.object({
  headings: z.array(z.object({ heading: z.string(), topic: z.string() })),
  lines: z.array(
    z.object({
      n: z.number().int(),
      action: z.enum(["question", "duplicate", "skip"]),
      text: z.string().nullable(),
      question_id: z.string().nullable(),
      same_as_line: z.number().int().nullable(),
    }),
  ),
});

const SYSTEM = `You turn lines from a person's Obsidian note into clean questions that other people can read.

You get:
- <lines>: new or edited lines from the note, numbered, each with the heading it sits under
- <headings>: section headings that need a clean topic name
- <orphans>: existing questions whose original line is gone; a new line may be an edited version of one
- <questions>: other existing questions, to spot duplicates

Answer for every numbered line, exactly once:
- question: the line asks something worth exploring. Give the clean question as text. If the line is an edited version of an orphan, give that orphan's id as question_id; otherwise question_id is null.
- duplicate: the line asks the same thing as an existing question (give its id as question_id) or as another numbered line (give that line's number as same_as_line).
- skip: the line isn't a question to explore.

For each heading in <headings>, give a clean topic name.

How to write a clean question (other people will read it):
- One clear question that makes sense on its own, ending with a question mark. Under 20 words.
- Keep the person's angle: what they wanted to know, not just the general subject. Don't add claims, facts or opinions that aren't in the line.
- Strip [[ ]] around words (keep the words) and leave out URLs.
- Remove personal details: family members, "I", "my", "me", names of people they know. Rephrase the question in general terms instead.
- If the line marks a fact as unsure (with ??, (?), "not sure", "I think" or similar), leave that fact out rather than state it.
- Fix spelling and grammar. Neutral tone, no slang, no emoji.
- Merge near-duplicates: if two lines (even under different headings) ask essentially the same thing, make one a question and mark the other a duplicate of it. Same for a line that repeats an existing question.
- Skip to-dos, reminders, notes and anything that isn't a question to explore (e.g. "buy the book", "email Sam", "read later").

How to write a topic: the heading's subject in plain words, 1 to 4 words, title case, without symbols, links or emoji (e.g. "## 💰 money stuff:" → "Money").

Unused fields are null.`;

async function askClaude(split: Split): Promise<{ headings: AiHeading[]; lines: AiLine[] }> {
  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  const lines = split.fresh.map((l, n) => ({ n, heading: l.heading, line: l.source }));
  const show = (qs: LiveQuestion[]) => qs.map((q) => ({ id: q.id, topic: q.topic, text: q.text }));
  const content = [
    `<lines>\n${JSON.stringify(lines)}\n</lines>`,
    `<headings>\n${JSON.stringify(split.headingsToClean)}\n</headings>`,
    `<orphans>\n${JSON.stringify(show(split.orphans))}\n</orphans>`,
    `<questions>\n${JSON.stringify(show(split.others))}\n</questions>`,
  ].join("\n\n");

  let response;
  try {
    response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium", format: zodOutputFormat(Answer) },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new Error("The AI service is busy. The next sync will try again.");
    if (e instanceof Anthropic.AuthenticationError) throw new Error("The AI key isn't valid. Check ANTHROPIC_API_KEY.");
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach the AI service.");
    if (e instanceof Anthropic.APIError) throw new Error(`The AI service returned an error (${e.status}): ${e.message}`);
    throw e;
  }

  if (response.stop_reason === "refusal") throw new Error("The AI declined to read this note.");
  if (response.stop_reason === "max_tokens") throw new Error("Too many new lines for one sync.");
  if (!response.parsed_output) throw new Error("The AI's answer couldn't be read.");
  return response.parsed_output;
}
