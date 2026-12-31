// Work kept in the browser while signed out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../data";
import * as guest from "./guest";

const MIN = 60_000;
let box: Map<string, string>;

beforeEach(() => {
  box = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => box.get(k) ?? null,
    setItem: (k: string, v: string) => void box.set(k, v),
    removeItem: (k: string) => void box.delete(k),
  });
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 15) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = (id = "s1") => guest.startSession({ id, projectId: "p1", questionId: null, goal: "Draft", startedAt: Date.now(), pausedAt: null, pausedMs: 0 });
const load = () => guest.loadGuest([]);

describe("a session without an account", () => {
  it("is still there after a refresh, from start to saved", async () => {
    await guest.createProject({ id: "p1", name: "Thesis" });
    await start();
    expect(load().running).toMatchObject({ id: "s1", goal: "Draft" });
    vi.advanceTimersByTime(30 * MIN);
    const done: Session = { id: "s1", projectId: "p1", questionId: null, goal: "Draft", startedAt: Date.now() - 30 * MIN, endedAt: Date.now(), pausedSeconds: 60, outcome: null, output: null, endReason: "stopped" };
    expect(await guest.stopSession(done)).toBe(true);
    await guest.saveOutcome("s1", "hit", "Intro");
    const { running, sessions, projects } = load();
    expect(running).toBeNull();
    expect(sessions).toEqual([{ ...done, outcome: "hit", output: "Intro" }]);
    expect(projects[0].name).toBe("Thesis");
  });

  it("only one can run at a time", async () => {
    await start();
    await expect(start("s2")).rejects.toThrow(/already running/);
  });

  it("closing the tab ends it, and a pause still going isn't counted", async () => {
    await start();
    vi.advanceTimersByTime(10 * MIN);
    await guest.savePause({ id: "s1", projectId: "p1", questionId: null, goal: "Draft", startedAt: Date.now() - 10 * MIN, pausedAt: Date.now(), pausedMs: 0 });
    vi.advanceTimersByTime(5 * MIN);
    guest.endSessionOnClose("s1");
    expect(load().sessions[0]).toMatchObject({ pausedSeconds: 300, endReason: "tab_closed", endedAt: Date.now() });
  });

  it("3 hours without a ping ends it at the last ping", async () => {
    await start();
    vi.advanceTimersByTime(20 * MIN);
    expect(await guest.pingSession("s1")).toBe(true);
    const last = Date.now();
    vi.advanceTimersByTime(181 * MIN);
    expect(await guest.pingSession("s1")).toBe(false);
    expect(load().sessions[0]).toMatchObject({ endedAt: last, endReason: "timeout" });
  });

  it("deleted sessions are left out, and Undo brings them back", async () => {
    await start();
    guest.endSessionOnClose("s1");
    await guest.setSessionDeleted("s1", true);
    expect(load().sessions).toEqual([]);
    expect(guest.guestWork()).toBeNull();
    await guest.setSessionDeleted("s1", false);
    expect(load().sessions).toHaveLength(1);
  });
});

describe("signing in", () => {
  it("hands over everything, ending a session still running", async () => {
    await guest.createProject({ id: "p1", name: "Thesis" });
    await start();
    vi.advanceTimersByTime(5 * MIN);
    expect(guest.guestWork()).toMatchObject({ projects: [{ name: "Thesis" }], sessions: [{ id: "s1", endedAt: Date.now() }] });
    guest.clearGuest();
    expect(guest.guestWork()).toBeNull();
  });
});

describe("when saving isn't possible", () => {
  it("says so, and never writes over work it can't read", async () => {
    box.set(guest.GUEST_KEY, "{broken");
    await expect(guest.createProject({ id: "p1", name: "X" })).rejects.toThrow(/can’t be read/);
    expect(box.get(guest.GUEST_KEY)).toBe("{broken");
  });
});
