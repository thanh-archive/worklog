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
//   3. Claude Haiku 5.5 suggests keep / update / add / archive per question
//   4. buildPlan (plan.ts) keeps only safe changes (no deletes, known ids)
//   5. apply_question_sync writes them in one transaction, stops above 30%
//      archived, and logs the run in sync_runs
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
import { buildPlan, fingerprint, stripLinks, type LiveQuestion } from "./plan.ts";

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

    // 3. Ask the AI what changed.
    const { data: rows, error: qError } = await admin.from("questions").select("id, text, topic").is("archived_at", null);
    if (qError) throw new Error(`Couldn't read the current questions: ${qError.message}`);
    const live = (rows ?? []) as LiveQuestion[];
    const items = await askClaude(stripLinks(note), live);

    // 4 + 5. Keep only safe changes, then write them (the database applies
    // the 30% stop and logs the run).
    const plan = buildPlan(live, items);
    const { data: applied, error: aError } = await admin.rpc("apply_question_sync", {
      p_file_hash: fileHash,
      p_adds: plan.adds,
      p_updates: plan.updates,
      p_archives: plan.archives,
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

// Flat on purpose: every instruction has the same four fields, unused ones
// null. buildPlan checks each one; nothing here is trusted as-is.
const Instructions = z.object({
  items: z.array(
    z.object({
      action: z.enum(["keep", "update", "add", "archive"]),
      id: z.string().nullable(),
      text: z.string().nullable(),
      topic: z.string().nullable(),
    }),
  ),
});

const SYSTEM = `You keep a list of questions in sync with an Obsidian note.

The note is Markdown. Questions sit under headings; the heading a question sits under is its topic. A question is usually one list item or line. Links have already been removed; ignore any that remain.

You get the note and the current list (each with an id). Return one instruction for every current question, plus one for each question that is new in the note:
- keep: the question is still in the note, unchanged. Give its id.
- update: the question is still there but reworded or moved under another heading. Give its id and the new text and topic. Rewording is an update, never an archive plus an add.
- archive: the question is no longer in the note. Give its id.
- add: a question in the note that isn't in the list. Give its text and topic, no id.

Copy question text exactly as written in the note, without list markers or checkboxes. Don't invent, merge or split questions. Ignore headings, blank lines and anything that isn't a question or item to explore. Unused fields are null.`;

async function askClaude(note: string, live: LiveQuestion[]) {
  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  const current = live.map((q) => ({ id: q.id, topic: q.topic, text: q.text }));

  let response;
  try {
    response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium", format: zodOutputFormat(Instructions) },
      system: SYSTEM,
      messages: [{
        role: "user",
        content: `<note>\n${note}\n</note>\n\n<current_questions>\n${JSON.stringify(current)}\n</current_questions>`,
      }],
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new Error("The AI service is busy. The next sync will try again.");
    if (e instanceof Anthropic.AuthenticationError) throw new Error("The AI key isn't valid. Check ANTHROPIC_API_KEY.");
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach the AI service.");
    if (e instanceof Anthropic.APIError) throw new Error(`The AI service returned an error (${e.status}).`);
    throw e;
  }

  if (response.stop_reason === "refusal") throw new Error("The AI declined to read this note.");
  if (response.stop_reason === "max_tokens") throw new Error("The note has too many questions for one sync.");
  if (!response.parsed_output) throw new Error("The AI's answer couldn't be read.");
  return response.parsed_output.items;
}
