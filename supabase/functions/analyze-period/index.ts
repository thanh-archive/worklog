// analyze-period: Charts → "Analyze this week". Signed-in people only (their
// sign-in token), and only ever about their own sessions. The logic is in
// handler.ts; this file wires it to the database, the calendars and Claude.
//
// Secrets: ANTHROPIC_API_KEY (the same one the question sync uses).
import Anthropic from "npm:@anthropic-ai/sdk@1.12.0";
import { getEvents } from "../_shared/calendar.ts";
import { adminClient, CORS, env, json, signedInUser } from "../_shared/http.ts";
import type { InputSession, Outcome, WorkType } from "../_shared/analysis-input.ts";
import { ANALYSIS_SCHEMA, type AnalysisResult, type Deps, HttpError, MODEL, StepError, analyzePeriod } from "./handler.ts";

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
      return failed.length === data.length ? null : events;
    },

    async cached(userId, type, start) {
      const { data, error } = await admin
        .from("period_analyses").select("input_hash, result")
        .eq("user_id", userId).eq("period_type", type).eq("period_start", start).maybeSingle();
      if (error) throw error;
      return data ? { inputHash: data.input_hash, result: data.result as AnalysisResult } : null;
    },

    async save(userId, type, start, inputHash, result) {
      const { error } = await admin.from("period_analyses").upsert(
        { user_id: userId, period_type: type, period_start: start, input_hash: inputHash, result, created_at: new Date().toISOString() },
        { onConflict: "user_id,period_type,period_start" },
      );
      if (error) throw error;
    },

    async claimCall(userId) {
      const { data, error } = await admin.rpc("claim_analysis_call", { p_user: userId, p_limit: 20 });
      if (error) throw error;
      return data === true;
    },

    async claude(system, user) {
      const response = await anthropic.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        // If Claude declines, the API re-runs the request on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: ANALYSIS_SCHEMA } },
        system,
        messages: [{ role: "user", content: user }],
      });
      if (response.stop_reason === "refusal") throw new Error("Claude declined to write the analysis.");
      // A cut-off or malformed reply comes back as "" or bad JSON: the
      // handler checks it and tries once more.
      return response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const user = await signedInUser(req, adminClient());
    if (!user) return json({ error: "Sign in first." }, 401);
    const body = await req.json().catch(() => null);
    return json(await analyzePeriod(user.id, body, realDeps()));
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Claude is busy. Try again in a minute." }, 503);
    console.error(e instanceof Error ? e.message : e);
    // The step and the cause (no secrets or links are ever in these).
    return json({ error: `Couldn't write the analysis (${e instanceof StepError ? e.message : e instanceof Error ? e.message.slice(0, 300) : "unknown error"}).` }, 500);
  }
});
