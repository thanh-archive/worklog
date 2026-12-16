// classify-session: sets sessions.work_type with one Haiku call from the
// goal and output.
//
//   { session_id }        the app, right after a session is saved or edited
//                         (the person's sign-in token; their own session only).
//                         The session is already saved: if this fails,
//                         work_type just stays empty.
//   { action: "backfill", skip } scripts/backfill-work-types.mjs, with the
//                         service role key as the bearer token. Classifies
//                         up to 25 finished sessions that have none yet,
//                         after skipping `skip` of them (the ones that
//                         couldn't be sorted before); returns how many are left.
//
// Secrets: ANTHROPIC_API_KEY.
import Anthropic from "npm:@anthropic-ai/sdk@1.12.0";
import { adminClient, CORS, env, json, sameSecret, signedInUser } from "../_shared/http.ts";
import { classify, MODEL, SCHEMA, type WorkType } from "./classify.ts";

const BATCH = 25;

const anthropic = () => new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });

function asker(client: Anthropic) {
  return async (system: string, user: string) => {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system,
      messages: [{ role: "user", content: user }],
    });
    return response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  };
}

type Row = { id: string; goal: string | null; output: string | null };

async function classifyRow(admin: ReturnType<typeof adminClient>, ask: ReturnType<typeof asker>, row: Row): Promise<WorkType | null> {
  const type = await classify(row.goal, row.output, ask);
  if (!type) return null;
  const { error } = await admin.from("sessions").update({ work_type: type }).eq("id", row.id);
  if (error) throw new Error(error.message);
  return type;
}

// Finished sessions with something to read and no kind yet.
const unsorted = (admin: ReturnType<typeof adminClient>) =>
  admin.from("sessions").select("id, goal, output", { count: "exact" })
    .is("work_type", null).is("deleted_at", null).not("ended_at", "is", null)
    .or("goal.neq.,output.neq.");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const admin = adminClient();
    const body = await req.json().catch(() => ({}));

    if (body?.action === "backfill") {
      const bearer = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
      if (!key || !sameSecret(bearer, key)) return json({ error: "Only the backfill script can do this." }, 403);
      const skip = Number.isInteger(body.skip) && body.skip > 0 ? body.skip : 0;
      const { data, error } = await unsorted(admin).order("started_at").order("id").range(skip, skip + BATCH - 1);
      if (error) throw new Error(error.message);
      const ask = asker(anthropic());
      let done = 0, failed = 0;
      for (const row of data as Row[]) {
        try {
          if (await classifyRow(admin, ask, row)) done++;
          else failed++;
        } catch (e) {
          failed++;
          console.warn(`classify-session: ${row.id}: ${e instanceof Error ? e.message : e}`);
        }
      }
      const { count } = await unsorted(admin).limit(0);
      return json({ done, failed, left: count ?? null });
    }

    const user = await signedInUser(req, admin);
    if (!user) return json({ error: "Sign in first." }, 401);
    if (typeof body?.session_id !== "string") return json({ error: "Send session_id." }, 400);
    const { data, error } = await admin.from("sessions").select("id, goal, output")
      .eq("id", body.session_id).eq("user_id", user.id).not("ended_at", "is", null).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return json({ error: "No such session." }, 404);
    return json({ work_type: await classifyRow(admin, asker(anthropic()), data as Row) });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return json({ error: `Couldn't sort the session (${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}).` }, 500);
  }
});
