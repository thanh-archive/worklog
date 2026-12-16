// analyze-period: Charts → "Analyze this week". Signed-in people only (their
// sign-in token), and only ever about their own sessions. The logic is in
// handler.ts; this file wires it to the database, the calendars and Claude.
//
// The answer streams as lines of JSON (application/x-ndjson): progress
// events while it works, then {"result": …} or {"error": …, "status": …}.
//
// Secrets: ANTHROPIC_API_KEY (the same one the question sync uses).
import Anthropic from "npm:@anthropic-ai/sdk@1.12.0";
import { getEvents } from "../_shared/calendar.ts";
import { adminClient, CORS, env, json, signedInUser } from "../_shared/http.ts";
import type { InputSession, Outcome, WorkType } from "../_shared/analysis-input.ts";
import { ANALYSIS_SCHEMA, type AnalysisResult, type Deps, HttpError, MODEL, StepError, analyzePeriod } from "./handler.ts";

const encoder = new TextEncoder();

function realDeps(): Deps {
  const admin = adminClient();
  const anthropic = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });

  return {
    now: () => Date.now(),

    async user(userId) {
      const { data, error } = await admin.from("users").select("time_zone, created_at").eq("id", userId).single();
      if (error) throw error;
      return { timeZone: data.time_zone, createdAt: Date.parse(data.created_at) };
    },

    async sessions(userId, from, to) {
      const { data, error } = await admin
        .from("sessions")
        .select("started_at, ended_at, paused_seconds, goal, output, outcome, work_type, project_id, projects(name)")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .not("ended_at", "is", null)
        .gte("started_at", new Date(from).toISOString())
        .lt("started_at", new Date(to).toISOString())
        .order("started_at")
        .limit(5000);
      if (error) throw error;
      return (data as unknown as {
        started_at: string; ended_at: string; paused_seconds: number; goal: string | null; output: string | null;
        outcome: Outcome | null; work_type: WorkType | null; project_id: string | null; projects: { name: string } | null;
      }[]).map((r): InputSession => ({
        startedAt: Date.parse(r.started_at),
        endedAt: Date.parse(r.ended_at),
        pausedSeconds: r.paused_seconds,
        project: r.project_id ? (r.projects?.name ?? "Project") : "Explore",
        goal: r.goal,
        output: r.output,
        outcome: r.outcome,
        workType: r.work_type,
      }));
    },

    async calendar(userId, from, to) {
      const { data, error } = await admin.from("calendar_sources").select("id, url").eq("user_id", userId).order("created_at");
      if (error) throw error;
      if (!data.length) return null;
      const { events, failed } = await getEvents(userId, new Date(from), new Date(to), { sources: async () => data });
      if (failed.length) console.warn(`analyze-period: ${failed.length} of ${data.length} calendars couldn't be read`);
      if (failed.length === data.length) throw new Error("no calendar could be read");
      return events;
    },

    async cached(userId, type, start) {
      const { data, error } = await admin
        .from("period_analyses").select("input_hash, sessions_hash, result")
        .eq("user_id", userId).eq("period_type", type).eq("period_start", start).maybeSingle();
      if (error) throw error;
      return data ? { inputHash: data.input_hash, sessionsHash: data.sessions_hash, result: data.result as AnalysisResult } : null;
    },

    async save(userId, type, start, { inputHash, sessionsHash, result }) {
      const { error } = await admin.from("period_analyses").upsert(
        {
          user_id: userId, period_type: type, period_start: start, input_hash: inputHash, sessions_hash: sessionsHash,
          result, created_at: new Date().toISOString(),
        },
        { onConflict: "user_id,period_type,period_start" },
      );
      if (error) throw error;
    },

    async claimCall(userId) {
      const { data, error } = await admin.rpc("claim_analysis_call", { p_user: userId, p_limit: 20 });
      if (error) throw error;
      return data === true;
    },

    async claude(system, user, onText) {
      const stream = anthropic.beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        // If Claude declines, the API re-runs the request on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: ANALYSIS_SCHEMA } },
        system,
        messages: [{ role: "user", content: user }],
      });
      stream.on("text", (_delta, textSoFar) => onText(textSoFar));
      const response = await stream.finalMessage();
      if (response.stop_reason === "refusal") throw new Error("Claude declined to write the analysis.");
      // A cut-off or malformed reply comes back as "" or bad JSON: the
      // handler checks it and tries once more.
      return response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    },
  };
}

// The message for something that went wrong, and its HTTP-style status.
function failure(e: unknown): { error: string; status: number } {
  if (e instanceof HttpError) return { error: e.message, status: e.status };
  if (e instanceof Anthropic.RateLimitError) return { error: "Claude is busy. Try again in a minute.", status: 503 };
  console.error(e instanceof Error ? e.message : e);
  // The step and the cause (no secrets or links are ever in these).
  return { error: `Couldn't write the analysis (${e instanceof StepError ? e.message : e instanceof Error ? e.message.slice(0, 300) : "unknown error"}).`, status: 500 };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  let userId: string;
  let body: unknown;
  try {
    const user = await signedInUser(req, adminClient());
    if (!user) return json({ error: "Sign in first." }, 401);
    userId = user.id;
    body = await req.json().catch(() => null);
  } catch (e) {
    const f = failure(e);
    return json({ error: f.error }, f.status);
  }

  // From here on the answer is a stream: one JSON object per line.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const line = (o: object) => controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`));
      try {
        line({ result: await analyzePeriod(userId, body, realDeps(), line) });
      } catch (e) {
        line(failure(e));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { ...CORS, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
});
