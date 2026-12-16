// analyze-period's logic, with the database, calendars and Claude passed in
// (index.ts wires the real ones; handler.test.ts passes fakes).
//
// POST { period_type: "W" | "M" | "6M" | "Y", period_start: ISO time }
//   1. Work out every number in code and write it as plain sentences
//      (_shared/analysis-input.ts), with the previous period's "One thing
//      to try" if there was one.
//   2. Hash that input. A saved analysis with the same hash is returned
//      as is: new or edited sessions change the hash, so it refreshes itself.
//   3. Otherwise ask Claude (at most 20 times per person per 24 hours),
//      check the reply's shape (one retry), save it and return it.
import {
  type CalendarEvent, type InputSession, type PeriodType, Zone,
  buildAnalysisText, loadFrom, resolvePeriod,
} from "../_shared/analysis-input.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";

export const MODEL = "claude-sonnet-5-5";
export const DAILY_LIMIT = 20;

export type Pattern = { title: string; body: string };
export type Analysis = {
  headline: string;
  summary: string | null;
  made: string | null;
  patterns: Pattern[]; // up to 3
  try: string;
};
// What the app gets back: the review plus the footer's numbers.
export type AnalysisResult = Analysis & {
  label: string; // "Dec 7 - 13, 2026"
  sessions: number; // in the period
  latelySessions: number; // in the 8 weeks to its end
  calendar: boolean; // the calendar was read
};

export type Deps = {
  now: () => number;
  user: (userId: string) => Promise<{ timeZone: string; createdAt: number }>;
  sessions: (userId: string, from: number, to: number) => Promise<InputSession[]>;
  // Timed events, or null when no calendar is connected or none could be read.
  calendar: (userId: string, from: number, to: number) => Promise<CalendarEvent[] | null>;
  cached: (userId: string, type: PeriodType, start: string) => Promise<{ inputHash: string; result: AnalysisResult } | null>;
  save: (userId: string, type: PeriodType, start: string, inputHash: string, result: AnalysisResult) => Promise<void>;
  claimCall: (userId: string) => Promise<boolean>; // false = today's limit is used up
  claude: (system: string, user: string) => Promise<string>; // the reply's JSON text
};

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// An unexpected failure, labelled with the step it happened in, so the
// panel (and the logs) can say what went wrong.
export class StepError extends Error {
  constructor(readonly step: string, cause: unknown) {
    // Supabase errors are plain objects with a message, not Errors.
    const text = cause instanceof Error ? cause.message
      : typeof cause === "object" && cause && "message" in cause ? String((cause as { message: unknown }).message)
      : String(cause);
    super(`${step}: ${text}`.slice(0, 300));
  }
}

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HttpError || e instanceof StepError) throw e;
    throw new StepError(name, e);
  }
}

// The JSON shape Claude must return (structured outputs). "Exactly three"
// patterns is asked for in the prompt; structured outputs can't require an
// array length, so the check below takes up to 3.
export const ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "summary", "made", "patterns", "try"],
  properties: {
    headline: { type: "string" },
    summary: { type: "string" },
    made: { type: "string" },
    patterns: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "body"],
        properties: { title: { type: "string" }, body: { type: "string" } },
      },
    },
    try: { type: "string" },
  },
};

const filled = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const orNull = (v: unknown): string | null => (filled(v) ? v.trim() : null);

// The reply, checked. Headline and try are required; an empty summary or
// "made" is left out; patterns without a title and body are dropped, and
// at most 3 are kept. Returns why when the shape is wrong.
export function readAnalysis(reply: string): Analysis | { problem: string } {
  let x: Record<string, unknown>;
  try {
    x = JSON.parse(reply);
  } catch {
    return { problem: reply ? "not JSON" : "empty reply" };
  }
  if (!x || typeof x !== "object") return { problem: "not an object" };
  if (!filled(x.headline)) return { problem: "no headline" };
  if (!filled(x.try)) return { problem: "no try" };
  if (x.patterns !== undefined && x.patterns !== null && !Array.isArray(x.patterns)) return { problem: "patterns isn't a list" };
  const patterns = ((x.patterns as unknown[] | null) ?? [])
    .filter((p): p is Pattern => !!p && typeof p === "object" && filled((p as Pattern).title) && filled((p as Pattern).body))
    .slice(0, 3)
    .map((p) => ({ title: p.title.trim(), body: p.body.trim() }));
  return { headline: x.headline.trim(), summary: orNull(x.summary), made: orNull(x.made), patterns, try: x.try.trim() };
}

async function sha256(s: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function analyzePeriod(userId: string, body: unknown, deps: Deps): Promise<AnalysisResult & { cached: boolean }> {
  const { period_type: type, period_start: startText } = (body ?? {}) as { period_type?: unknown; period_start?: unknown };
  if (typeof startText !== "string" || typeof type !== "string") throw new HttpError(400, "Send period_type and period_start.");

  const now = deps.now();
  const me = await step("reading your account", () => deps.user(userId));
  let zone: Zone;
  try {
    zone = new Zone(me.timeZone);
  } catch {
    zone = new Zone("UTC");
  }
  const period = resolvePeriod(type as PeriodType, Date.parse(startText), zone, now, me.createdAt);
  if (!period) throw new HttpError(400, `That isn't the start of a period (${type} ${startText}, time zone ${zone.name}).`);

  // 1. The numbers, as sentences.
  const from = loadFrom(period, zone);
  const sessions = await step("reading your sessions", () => deps.sessions(userId, from, period.end));
  // A calendar that can't be read never stops the analysis: it's left out.
  const events = await deps.calendar(userId, from - 60 * 60_000, zone.addDays(zone.startOfDay(now), 8)).catch((e) => {
    console.warn(`analyze-period: calendars skipped: ${e instanceof Error ? e.message : e}`);
    return null;
  });
  const key = new Date(period.start).toISOString();
  const lastTry = period.previous
    ? (await step("reading the last review", () => deps.cached(userId, period.type, new Date(period.previous!.start).toISOString())))?.result.try ?? null
    : null;
  const input = buildAnalysisText({ period, zone, now, createdAt: me.createdAt, sessions, events, lastTry });
  const message = input.text;

  // 2. The cache.
  const inputHash = await sha256(JSON.stringify([MODEL, SYSTEM_PROMPT, message]));
  const saved = await step("reading the saved analysis", () => deps.cached(userId, period.type, key));
  if (saved && saved.inputHash === inputHash) return { ...saved.result, cached: true };

  // 3. Claude.
  if (!(await step("checking today's limit", () => deps.claimCall(userId)))) {
    throw new HttpError(429, `You've run ${DAILY_LIMIT} analyses in the last day. Try again tomorrow.`);
  }
  let analysis: Analysis | null = null;
  let problem = "";
  for (let attempt = 0; attempt < 2 && !analysis; attempt++) {
    const read = readAnalysis(await step("asking Claude", () => deps.claude(SYSTEM_PROMPT, message)));
    if ("problem" in read) {
      problem = read.problem;
      console.warn(`analyze-period: reply ${attempt + 1} rejected: ${problem}`);
    } else analysis = read;
  }
  if (!analysis) throw new Error(`Claude's reply didn't have the right shape twice (${problem})`);

  const result: AnalysisResult = { ...analysis, label: period.label, sessions: input.sessions, latelySessions: input.latelySessions, calendar: input.calendar };
  await step("saving the analysis", () => deps.save(userId, period.type, key, inputHash, result));
  return { ...result, cached: false };
}
