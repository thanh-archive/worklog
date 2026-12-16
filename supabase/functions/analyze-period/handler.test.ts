// Tests for analyze-period's handler, with Claude and the database faked.
import { describe, expect, it, vi } from "vitest";
import { type InputSession, Zone } from "../_shared/analysis-input";
import { type AnalysisResult, type Deps, HttpError, MODEL, analyzePeriod, readAnalysis } from "./handler";
import { SYSTEM_PROMPT } from "./prompt";

const z = new Zone("America/New_York");
const at = (m: number, d: number, h: number) => z.time(2026, m, d, h);
const NOW = at(12, 16, 12);
const WEEK = new Date(at(12, 7, 0)).toISOString();

const s = (start: number, outcome: InputSession["outcome"]): InputSession =>
  ({ startedAt: start, endedAt: start + 3_600_000, pausedSeconds: 0, project: "Thesis", goal: "Write", output: null, outcome, workType: "writing" });
const FOUR = [s(at(12, 7, 9), "hit"), s(at(12, 8, 9), "hit"), s(at(12, 9, 9), "missed"), s(at(12, 1, 9), "hit")];

const GOOD = {
  headline: "A steadier week than the last, mostly because you kept to mornings.",
  summary: "Three mornings in a row carried it. Wednesday stalled.",
  made: "You drafted most of the Thesis intro. The Wednesday session ended without a draft.",
  patterns: [
    { title: "Mornings are when you finish things.", body: "Almost every morning session lately ended with the goal met." },
    { title: "A big day buys a quiet one.", body: "After a long day you usually do much less." },
    { title: "Free time goes unused.", body: "You worked in about a third of your free time." },
  ],
  try: "Test one long Thesis session on Thursday, 9 to 11:30am.",
};

// A fake world: an in-memory cache and a Claude that answers from a list.
function world(replies: string[], sessions = FOUR, overrides: Partial<Deps> = {}) {
  const store = new Map<string, { inputHash: string; result: AnalysisResult }>();
  const deps: Deps = {
    now: () => NOW,
    user: async () => ({ timeZone: "America/New_York", createdAt: at(1, 1, 0) }),
    sessions: vi.fn(async () => sessions),
    calendar: vi.fn(async () => null),
    cached: async (u, t, st) => store.get(`${u}/${t}/${st}`) ?? null,
    save: vi.fn(async (u, t, st, inputHash, result) => void store.set(`${u}/${t}/${st}`, { inputHash, result })),
    claimCall: vi.fn(async () => true),
    claude: vi.fn(async () => replies.shift() ?? "{}"),
    ...overrides,
  };
  return deps;
}

const ask = (deps: Deps, body: object = { period_type: "W", period_start: WEEK }) => analyzePeriod("ann", body, deps);

describe("analyze-period", () => {
  it("sends the verbatim prompt and the numbers to Claude, and returns the analysis with the footer's numbers", async () => {
    const deps = world([JSON.stringify(GOOD)]);
    const result = await ask(deps);
    expect(result).toEqual({ ...GOOD, label: "Dec 7 - 13, 2026", sessions: 3, latelySessions: 4, calendar: false, cached: false });
    const [system, user] = vi.mocked(deps.claude).mock.calls[0];
    expect(system).toBe(SYSTEM_PROMPT);
    expect(user).toContain("When\nThis week is Dec 7 - 13, 2026.");
    expect(user).toContain("Amount\nThis week: 3 hours over 3 sessions.\nLast week: 1 hour over 1 session.");
    expect(user).not.toContain("One thing to try");
    expect(MODEL).toBe("claude-sonnet-5-5");
  });

  it("answers from the cache while nothing has changed", async () => {
    const deps = world([JSON.stringify(GOOD)]);
    await ask(deps);
    const again = await ask(deps);
    expect(again.cached).toBe(true);
    expect(deps.claude).toHaveBeenCalledTimes(1);
    expect(deps.claimCall).toHaveBeenCalledTimes(1);
  });

  it("writes it again when a session changes", async () => {
    const sessions = [...FOUR];
    const deps = world([JSON.stringify(GOOD), JSON.stringify({ ...GOOD, headline: "New." })], sessions);
    await ask(deps);
    sessions[2] = { ...sessions[2], outcome: "hit" }; // an edited outcome
    const again = await ask(deps);
    expect([again.cached, again.headline]).toEqual([false, "New."]);
  });

  it("tries once more when the reply has the wrong shape, then gives up", async () => {
    const fixed = world(["not json", JSON.stringify(GOOD)]);
    expect((await ask(fixed)).headline).toBe(GOOD.headline);
    expect(fixed.claude).toHaveBeenCalledTimes(2);

    const broken = world(["{}", JSON.stringify({ ...GOOD, patterns: "three" })]);
    await expect(ask(broken)).rejects.toThrow("right shape twice (patterns isn't a list)");
    expect(broken.save).not.toHaveBeenCalled();
  });

  it("stops at the daily limit without calling Claude", async () => {
    const deps = world([JSON.stringify(GOOD)], FOUR, { claimCall: vi.fn(async () => false) });
    await expect(ask(deps)).rejects.toMatchObject({ status: 429 });
    expect(deps.claude).not.toHaveBeenCalled();
  });

  it("shows Claude last week's one thing to try", async () => {
    const deps = world([JSON.stringify(GOOD), JSON.stringify(GOOD)]);
    await ask(deps, { period_type: "W", period_start: new Date(at(11, 30, 0)).toISOString() });
    await ask(deps);
    expect(vi.mocked(deps.claude).mock.calls[1][1]).toContain(`Last week's "One thing to try"\n${GOOD.try}`);
  });

  it("refuses a bad period", async () => {
    await expect(ask(world([]), { period_type: "W", period_start: new Date(at(12, 8, 0)).toISOString() })).rejects.toBeInstanceOf(HttpError);
    await expect(ask(world([]), {})).rejects.toMatchObject({ status: 400 });
  });

  it("asks for sessions and calendar events far enough back", async () => {
    const deps = world([JSON.stringify(GOOD)]);
    await ask(deps);
    // 8 weeks to the week's end, plus the day before (for "the day after …")
    expect(vi.mocked(deps.sessions).mock.calls[0].slice(1)).toEqual([at(10, 18, 0), at(12, 14, 0)]);
    expect(vi.mocked(deps.calendar).mock.calls[0][2]).toBe(at(12, 24, 0)); // through the next 7 days
  });

  it("goes on without the calendar when it can't be read, and names the step that failed", async () => {
    const deps = world([JSON.stringify(GOOD)], FOUR, { calendar: vi.fn(async () => { throw new Error("CPU"); }) });
    expect((await ask(deps)).headline).toBe(GOOD.headline);
    const failing = world([], FOUR, { sessions: vi.fn(async () => { throw new Error("relation missing"); }) });
    await expect(ask(failing)).rejects.toThrow("reading your sessions: relation missing");
    const denied = world([], FOUR, { user: vi.fn(async () => { throw { message: "permission denied for table users", code: "42501" }; }) });
    await expect(ask(denied)).rejects.toThrow("reading your account: permission denied for table users");
  });
});

describe("readAnalysis", () => {
  it("needs a headline and a try; the rest may be left out", () => {
    expect(readAnalysis(JSON.stringify(GOOD))).toEqual(GOOD);
    expect(readAnalysis(JSON.stringify({ ...GOOD, summary: "", made: null }))).toMatchObject({ summary: null, made: null });
    expect(readAnalysis(JSON.stringify({ ...GOOD, try: null }))).toEqual({ problem: "no try" });
    expect(readAnalysis(JSON.stringify({ ...GOOD, headline: " " }))).toEqual({ problem: "no headline" });
    expect(readAnalysis("")).toEqual({ problem: "empty reply" });
    expect(readAnalysis("{")).toEqual({ problem: "not JSON" });
  });

  it("keeps at most three whole patterns", () => {
    const four = [...GOOD.patterns, { title: "Fourth.", body: "Extra." }];
    expect(readAnalysis(JSON.stringify({ ...GOOD, patterns: four })) ).toMatchObject({ patterns: GOOD.patterns });
    const gaps = [{ title: "No body.", body: "" }, GOOD.patterns[0], null];
    expect(readAnalysis(JSON.stringify({ ...GOOD, patterns: gaps }))).toMatchObject({ patterns: [GOOD.patterns[0]] });
    expect(readAnalysis(JSON.stringify({ ...GOOD, patterns: undefined }))).toMatchObject({ patterns: [] });
  });
});
