// Editing and deleting sessions (migration *_session_edits.sql).
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const PROJECT = "00000000-0000-0000-0000-0000000000f1";
const DONE = "00000000-0000-0000-0000-000000000001"; // finished, 1 hour, 10 min paused
const RUNNING = "00000000-0000-0000-0000-000000000002";

let db: PGlite;

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');
    insert into public.projects (id, user_id, name) values ('${PROJECT}', '${ANN}', 'Thesis');
    insert into public.sessions (id, user_id, project_id, goal, started_at, ended_at, paused_seconds, end_reason) values
      ('${DONE}', '${ANN}', '${PROJECT}', 'Draft', now() - interval '3 hours', now() - interval '2 hours', 600, 'stopped');
    insert into public.sessions (id, user_id, project_id, goal, started_at) values
      ('${RUNNING}', '${ANN}', '${PROJECT}', 'Now', now() - interval '10 minutes');
  `);
});

const ann = (sql: string) => runAs(db, ANN, sql);
const row = async (id = DONE) =>
  (await db.query<{ paused_seconds: number; goal: string; deleted: boolean }>(
    `select paused_seconds, goal, deleted_at is not null as deleted from public.sessions where id = '${id}'`,
  )).rows[0];

describe("time rules", () => {
  it("end must be after start", async () => {
    expect(await ann(`update public.sessions set ended_at = started_at where id = '${DONE}'`)).toMatch(/End must be after start/);
    expect(await ann(`update public.sessions set ended_at = started_at - interval '1 minute' where id = '${DONE}'`)).toMatch(/End must be after start/);
  });

  it("end can't be in the future", async () => {
    expect(await ann(`update public.sessions set ended_at = now() + interval '1 hour' where id = '${DONE}'`)).toMatch(/can't be in the future/);
  });

  it("a valid change goes through", async () => {
    expect(await ann(`update public.sessions set started_at = now() - interval '4 hours', ended_at = now() - interval '1 hour' where id = '${DONE}' returning id`)).toHaveLength(1);
  });
});

describe("paused time", () => {
  it("changing start resets paused time to 0", async () => {
    await ann(`update public.sessions set started_at = started_at - interval '5 minutes' where id = '${DONE}'`);
    expect((await row()).paused_seconds).toBe(0);
  });

  it("changing end resets paused time to 0", async () => {
    await ann(`update public.sessions set ended_at = ended_at + interval '5 minutes' where id = '${DONE}'`);
    expect((await row()).paused_seconds).toBe(0);
  });

  it("changing only the goal keeps paused time", async () => {
    await ann(`update public.sessions set goal = 'Better goal', outcome = 'hit', output = 'Done' where id = '${DONE}'`);
    expect(await row()).toMatchObject({ paused_seconds: 600, goal: "Better goal" });
  });
});

describe("the running session", () => {
  it("can't be edited", async () => {
    expect(await ann(`update public.sessions set goal = 'Changed' where id = '${RUNNING}'`)).toMatch(/can't be edited/);
    expect(await ann(`update public.sessions set started_at = now() - interval '1 hour' where id = '${RUNNING}'`)).toMatch(/can't be edited/);
  });

  it("can't be deleted, soft or hard", async () => {
    expect(await ann(`update public.sessions set deleted_at = now() where id = '${RUNNING}'`)).toMatch(/can't be deleted/);
    expect(await ann(`delete from public.sessions where id = '${RUNNING}' returning id`)).toEqual([]);
    expect(await row(RUNNING)).toBeDefined();
  });

  it("the timer can still pause and stop it", async () => {
    expect(await ann(`update public.sessions set paused_at = now() where id = '${RUNNING}' returning id`)).toHaveLength(1);
    expect(await ann(`update public.sessions set ended_at = now(), paused_at = null, end_reason = 'stopped' where id = '${RUNNING}' returning id`)).toHaveLength(1);
  });

  it("a finished session can't be reopened", async () => {
    expect(await ann(`update public.sessions set ended_at = null where id = '${DONE}'`)).toMatch(/can't be reopened/);
  });
});

describe("only your own sessions", () => {
  it("someone else can't edit or delete them", async () => {
    expect(await runAs(db, BO, `update public.sessions set goal = 'Hacked' where id = '${DONE}' returning id`)).toEqual([]);
    expect(await runAs(db, BO, `update public.sessions set deleted_at = now() where id = '${DONE}' returning id`)).toEqual([]);
    expect(await runAs(db, BO, `delete from public.sessions where id = '${DONE}' returning id`)).toEqual([]);
    expect(await row()).toMatchObject({ goal: "Draft", deleted: false });
  });

  it("visitors can't either", async () => {
    expect(await runAs(db, null, `update public.sessions set goal = 'x' where id = '${DONE}'`)).toMatch(/permission denied/);
  });
});

describe("delete and Undo", () => {
  const feed = async () => {
    const [{ token }] = (await ann("select * from public.my_calendar_feed(true)")) as { token: string }[];
    return (await db.query<{ f: unknown[] }>("select public.calendar_feed_sessions($1) as f", [token])).rows[0].f;
  };

  it("a deleted session drops out of the calendar feed; Undo brings it back", async () => {
    expect(await feed()).toHaveLength(1);
    await ann(`update public.sessions set deleted_at = now() where id = '${DONE}'`);
    expect(await feed()).toEqual([]);
    await ann(`update public.sessions set deleted_at = null where id = '${DONE}'`);
    expect(await feed()).toHaveLength(1);
    expect((await row()).paused_seconds).toBe(600); // Undo changes nothing else
  });

  it("the cleanup removes sessions deleted over 30 days ago, and only those", async () => {
    await db.exec(`
      insert into public.sessions (user_id, project_id, started_at, ended_at, end_reason, deleted_at) values
        ('${ANN}', '${PROJECT}', now() - interval '40 days', now() - interval '40 days' + interval '1 hour', 'stopped', now() - interval '31 days'),
        ('${ANN}', '${PROJECT}', now() - interval '20 days', now() - interval '20 days' + interval '1 hour', 'stopped', now() - interval '29 days');
    `);
    expect((await db.query<{ n: number }>("select public.purge_deleted_sessions() as n")).rows[0].n).toBe(1);
    expect((await db.query<{ n: number }>("select count(*)::int as n from public.sessions where deleted_at is not null")).rows[0].n).toBe(1);
    expect(await row()).toBeDefined();
  });

  it("only the scheduler can run the cleanup", async () => {
    expect(await ann("select public.purge_deleted_sessions()")).toMatch(/permission denied/);
  });
});
