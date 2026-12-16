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
  ({ startedAt: start, endedAt: start + 3_600_000, pausedSeconds: 0, project: "Thesis", goal: "Write", output: null, outcome });
const FOUR = [s(at(12, 7, 9), "hit"), s(at(12, 8, 9), "hit"), s(at(12, 9, 9), "missed"), s(at(12, 1, 9), "hit")];

const GOOD = {
  headline: "Your hit rate held at 67% while hours went up.",
  verdict: "better",
  versus_last: "You logged 3.0h, up from 1.0h. Hit rate is 67% so far.",
  where_time_went: "All of it went to Thesis. Most sessions were writing.",
  best_conditions: "Morning sessions hit more often. That pattern needs more sessions to be sure.",
  leak: null,
  try: "Put one 60-minute Thesis session in Thursday's 10:00 slot.",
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
    expect(result).toEqual({ ...GOOD, label: "Dec 7 - 13, 2026", sessions: 4, span: "8 weeks", cached: false });
    const [system, user] = vi.mocked(deps.claude).mock.calls[0];
    expect(system).toBe(SYSTEM_PROMPT);
    expect(user).toContain("Period: Dec 7 - 13, 2026\nCompared with: last week\nTime zone: America/New_York");
    expect(user).toContain('"hit_rate":67');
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

    const broken = world(["{}", JSON.stringify({ ...GOOD, verdict: "great" })]);
    await expect(ask(broken)).rejects.toThrow('right shape twice (verdict "great")');
    expect(broken.save).not.toHaveBeenCalled();
  });

  it("stops at the daily limit without calling Claude", async () => {
    const deps = world([JSON.stringify(GOOD)], FOUR, { claimCall: vi.fn(async () => false) });
    await expect(ask(deps)).rejects.toMatchObject({ status: 429 });
    expect(deps.claude).not.toHaveBeenCalled();
  });

  it("with fewer than 3 sessions, keeps only headline and try", async () => {
    const short = { headline: "Too little to compare yet.", verdict: null, versus_last: null, where_time_went: null, best_conditions: null, leak: null, try: "Do one session." };
    const result = await ask(world([JSON.stringify(short)], [FOUR[0]]));
    expect(result).toMatchObject({ ...short, cached: false });
  });

  it("refuses a bad period", async () => {
    await expect(ask(world([]), { period_type: "W", period_start: new Date(at(12, 8, 0)).toISOString() })).rejects.toBeInstanceOf(HttpError);
    await expect(ask(world([]), {})).rejects.toMatchObject({ status: 400 });
  });

  it("asks for sessions and calendar events far enough back", async () => {
    const deps = world([JSON.stringify(GOOD)]);
    await ask(deps);
    expect(vi.mocked(deps.sessions).mock.calls[0].slice(1)).toEqual([at(10, 19, 0), at(12, 14, 0)]); // 8 weeks to the week's end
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
  it("needs a headline and a try; every other section may be left out", () => {
    expect(readAnalysis(JSON.stringify(GOOD), 5)).toEqual(GOOD);
    expect(readAnalysis(JSON.stringify({ ...GOOD, leak: "Evenings miss." }), 5)).toMatchObject({ leak: "Evenings miss." });
    // Too few sessions in a group, or nothing to compare with: Claude leaves it out.
    expect(readAnalysis(JSON.stringify({ ...GOOD, best_conditions: null, verdict: null, versus_last: "" }), 5))
      .toMatchObject({ best_conditions: null, verdict: null, versus_last: null, where_time_went: GOOD.where_time_went });
    expect(readAnalysis(JSON.stringify({ ...GOOD, try: null }), 5)).toEqual({ problem: "no try" });
    expect(readAnalysis(JSON.stringify({ ...GOOD, verdict: "great" }), 5)).toEqual({ problem: 'verdict "great"' });
    expect(readAnalysis("", 5)).toEqual({ problem: "empty reply" });
  });

  it("with fewer than 3 sessions, drops everything but headline and try", () => {
    expect(readAnalysis(JSON.stringify(GOOD), 2)).toEqual({
      headline: GOOD.headline, verdict: null, versus_last: null, where_time_went: null, best_conditions: null, leak: null, try: GOOD.try,
    });
  });
});
