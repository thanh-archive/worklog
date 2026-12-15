// Tests for the session heartbeat functions (migration *_session_heartbeat.sql).
//
// Runs the real migration files in PGlite (see db.ts). The pg_cron schedule
// isn't run here: PGlite has no scheduler.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const PROJECT = "00000000-0000-0000-0000-0000000000f1";
const BO_PROJECT = "00000000-0000-0000-0000-0000000000f2";

let db: PGlite;

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');
    insert into public.projects (id, user_id, name) values ('${PROJECT}', '${ANN}', 'Thesis'), ('${BO_PROJECT}', '${BO}', 'Bo''s project');
  `);
});

// Add a session for Ann (or Bo). Times are SQL, relative to now().
async function addSession(opts: {
  id: string; user?: string; started: string; lastPing: string;
  pausedAt?: string; pausedSeconds?: number; ended?: string;
}) {
  const user = opts.user ?? ANN;
  const project = user === ANN ? PROJECT : BO_PROJECT;
  await db.exec(`
    insert into public.sessions (id, user_id, project_id, started_at, last_ping_at, paused_at, paused_seconds, ended_at, end_reason)
    values ('${opts.id}', '${user}', '${project}', ${opts.started}, ${opts.lastPing},
            ${opts.pausedAt ?? "null"}, ${opts.pausedSeconds ?? 0}, ${opts.ended ?? "null"},
            ${opts.ended ? "'stopped'" : "null"})
  `);
}

type Row = { ended_at: Date | null; last_ping_at: Date; paused_at: Date | null; paused_seconds: number; end_reason: string | null };
async function row(id: string): Promise<Row> {
  return (await db.query<Row>(`select ended_at, last_ping_at, paused_at, paused_seconds, end_reason from public.sessions where id = '${id}'`)).rows[0];
}

async function endStale(): Promise<number> {
  return (await db.query<{ n: number }>("select public.end_stale_sessions() as n")).rows[0].n;
}

const as = <T>(who: string | null, sql: string) => runAs<T>(db, who, sql);

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("end_stale_sessions", () => {
  it("ends a session with no ping for over 3 hours: ended_at = last ping, end_reason = timeout", async () => {
    await addSession({ id: id(1), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'" });
    expect(await endStale()).toBe(1);
    const r = await row(id(1));
    expect(r.ended_at).toEqual(r.last_ping_at);
    expect(r.end_reason).toBe("timeout");
    expect(r.paused_seconds).toBe(0);
  });

  it("leaves a session alone if it pinged within the last 3 hours", async () => {
    await addSession({ id: id(2), started: "now() - interval '5 hours'", lastPing: "now() - interval '2 hours 50 minutes'" });
    expect(await endStale()).toBe(0);
    expect((await row(id(2))).ended_at).toBeNull();
  });

  it("leaves a session alone after a short silence (Safari suspends hidden tabs after 8 minutes)", async () => {
    await addSession({ id: id(16), started: "now() - interval '1 hour'", lastPing: "now() - interval '50 minutes'" });
    expect(await endStale()).toBe(0);
    expect((await row(id(16))).ended_at).toBeNull();
  });

  it("leaves already-ended sessions alone", async () => {
    await addSession({ id: id(3), started: "now() - interval '2 hours'", lastPing: "now() - interval '1 hour'", ended: "now() - interval '90 minutes'" });
    const before = await row(id(3));
    expect(await endStale()).toBe(0);
    expect(await row(id(3))).toEqual(before);
  });

  it("if paused, adds the paused time up to the last ping and clears paused_at", async () => {
    // Paused 10 minutes before the last ping (4 hours ago), 5 minutes paused before that.
    await addSession({
      id: id(4), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'",
      pausedAt: "now() - interval '4 hours 10 minutes'", pausedSeconds: 300,
    });
    await endStale();
    const r = await row(id(4));
    expect(r.paused_seconds).toBe(300 + 600);
    expect(r.paused_at).toBeNull();
    expect(r.ended_at).toEqual(r.last_ping_at);
  });

  it("a pause that started after the last ping adds nothing", async () => {
    await addSession({
      id: id(5), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'",
      pausedAt: "now() - interval '3 hours 58 minutes'", pausedSeconds: 60,
    });
    await endStale();
    expect((await row(id(5))).paused_seconds).toBe(60);
  });

  it("ends stale sessions for every person at once and reports how many", async () => {
    await addSession({ id: id(6), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'" });
    await addSession({ id: id(7), user: BO, started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'" });
    expect(await endStale()).toBe(2);
  });

  it("an odd row (last ping before start) still ends cleanly and doesn't block the others", async () => {
    await addSession({ id: id(8), started: "now() - interval '4 hours'", lastPing: "now() - interval '5 hours'" });
    await addSession({ id: id(9), user: BO, started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'" });
    expect(await endStale()).toBe(2);
    const r = await (await db.query<{ same: boolean; paused_seconds: number }>(
      `select ended_at = started_at as same, paused_seconds from public.sessions where id = '${id(8)}'`,
    )).rows[0];
    expect(r).toEqual({ same: true, paused_seconds: 0 });
  });

  it("signed-in people and visitors can't run it", async () => {
    expect(await as(ANN, "select public.end_stale_sessions()")).toMatch(/permission denied/);
    expect(await as(null, "select public.end_stale_sessions()")).toMatch(/permission denied/);
  });
});

describe("ping_session", () => {
  it("updates last_ping_at on your own open session and returns true", async () => {
    await addSession({ id: id(10), started: "now() - interval '1 hour'", lastPing: "now() - interval '2 minutes'" });
    const before = (await row(id(10))).last_ping_at;
    expect(await as(ANN, `select public.ping_session('${id(10)}') as ok`)).toEqual([{ ok: true }]);
    expect((await row(id(10))).last_ping_at.getTime()).toBeGreaterThan(before.getTime());
  });

  it("returns false for a session that already ended (so the app opens Finish)", async () => {
    await addSession({ id: id(11), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'" });
    await endStale();
    expect(await as(ANN, `select public.ping_session('${id(11)}') as ok`)).toEqual([{ ok: false }]);
  });

  it("a ping 10 minutes late (tab was suspended) keeps the session going", async () => {
    await addSession({ id: id(17), started: "now() - interval '1 hour'", lastPing: "now() - interval '10 minutes'" });
    expect(await as(ANN, `select public.ping_session('${id(17)}') as ok`)).toEqual([{ ok: true }]);
    expect((await row(id(17))).ended_at).toBeNull();
  });

  it("a ping over 3 hours late ends the session like the job would, and returns false", async () => {
    // Tab came back after 4 hours; the 5-minute job hasn't run yet.
    await addSession({
      id: id(15), started: "now() - interval '5 hours'", lastPing: "now() - interval '4 hours'",
      pausedAt: "now() - interval '4 hours 2 minutes'", pausedSeconds: 0,
    });
    expect(await as(ANN, `select public.ping_session('${id(15)}') as ok`)).toEqual([{ ok: false }]);
    const r = await row(id(15));
    expect(r.end_reason).toBe("timeout");
    expect(r.ended_at).toEqual(r.last_ping_at);
    expect(r.paused_seconds).toBe(120); // paused 2 min before the last ping
    expect(r.paused_at).toBeNull();
  });

  it("can't touch someone else's session", async () => {
    await addSession({ id: id(12), user: BO, started: "now() - interval '1 hour'", lastPing: "now() - interval '2 minutes'" });
    const before = (await row(id(12))).last_ping_at;
    expect(await as(ANN, `select public.ping_session('${id(12)}') as ok`)).toEqual([{ ok: false }]);
    expect((await row(id(12))).last_ping_at).toEqual(before);
  });

  it("visitors who aren't signed in can't call it", async () => {
    expect(await as(null, `select public.ping_session('${id(1)}')`)).toMatch(/permission denied/);
  });
});

describe("end_my_session (tab closing)", () => {
  it("ends your own open session now with end_reason = tab_closed, counting a pause still going", async () => {
    await addSession({
      id: id(13), started: "now() - interval '1 hour'", lastPing: "now() - interval '30 seconds'",
      pausedAt: "now() - interval '10 minutes'", pausedSeconds: 120,
    });
    expect(await as(ANN, `select public.end_my_session('${id(13)}') as ok`)).toEqual([{ ok: true }]);
    const r = await row(id(13));
    expect(r.end_reason).toBe("tab_closed");
    expect(r.paused_at).toBeNull();
    expect(r.paused_seconds).toBeGreaterThanOrEqual(120 + 600);
    expect(r.paused_seconds).toBeLessThan(120 + 600 + 5);
  });

  it("can't end someone else's session", async () => {
    await addSession({ id: id(14), user: BO, started: "now() - interval '1 hour'", lastPing: "now()" });
    expect(await as(ANN, `select public.end_my_session('${id(14)}') as ok`)).toEqual([{ ok: false }]);
    expect((await row(id(14))).ended_at).toBeNull();
  });
});
