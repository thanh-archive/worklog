// Calendar feed tokens (migration *_calendar_feed.sql): a replaced token
// stops working, and a feed only ever shows its owner's finished sessions.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";

let db: PGlite;

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');
    insert into public.projects (id, user_id, name) values
      ('00000000-0000-0000-0000-0000000000f1', '${ANN}', 'Thesis'),
      ('00000000-0000-0000-0000-0000000000f2', '${BO}', 'Bo''s project');
    insert into public.sessions (user_id, project_id, goal, started_at, ended_at, end_reason, outcome) values
      ('${ANN}', '00000000-0000-0000-0000-0000000000f1', 'Ann finished', now() - interval '3 hours', now() - interval '2 hours', 'stopped', 'hit'),
      ('${BO}',  '00000000-0000-0000-0000-0000000000f2', 'Bo finished',  now() - interval '3 hours', now() - interval '2 hours', 'stopped', null);
    insert into public.sessions (user_id, project_id, goal, started_at) values
      ('${ANN}', '00000000-0000-0000-0000-0000000000f1', 'Ann still running', now() - interval '10 minutes');
  `);
});

type Feed = { token: string; google: boolean };
const myFeed = async (who: string, create: boolean) => (await runAs<Feed>(db, who, `select * from public.my_calendar_feed(${create})`)) as Feed[];
const feed = async (token: string) =>
  (await db.query<{ f: { goal: string; outcome: string | null; project_name: string }[] | null }>(
    "select public.calendar_feed_sessions($1) as f", [token],
  )).rows[0].f;

describe("tokens", () => {
  it("you don't have a feed until you ask for one", async () => {
    expect(await myFeed(ANN, false)).toEqual([]);
  });

  it("asking makes one long random token, and asking again gives the same one", async () => {
    const [first] = await myFeed(ANN, true);
    expect(first.token).toMatch(/^[0-9a-f]{64}$/);
    expect(await myFeed(ANN, true)).toEqual([first]);
    expect(await myFeed(ANN, false)).toEqual([first]);
  });

  it("everyone gets a different token", async () => {
    const [a] = await myFeed(ANN, true);
    const [b] = await myFeed(BO, true);
    expect(a.token).not.toBe(b.token);
  });

  it("Add to Google Calendar remembers it, and makes the feed if needed", async () => {
    const [marked] = (await runAs<Feed>(db, ANN, "select * from public.mark_calendar_in_google()")) as Feed[];
    expect(marked.google).toBe(true);
    expect(marked.token).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a replaced token stops working", () => {
  it("Stop showing gives a new token; the old link returns nothing, the new one works", async () => {
    const [before] = (await runAs<Feed>(db, ANN, "select * from public.mark_calendar_in_google()")) as Feed[];
    expect(await feed(before.token)).not.toBeNull();

    const [after] = (await runAs<Feed>(db, ANN, "select * from public.replace_calendar_token()")) as Feed[];
    expect(after.token).not.toBe(before.token);
    expect(after.google).toBe(false);
    expect(await feed(before.token)).toBeNull();
    expect(await feed(after.token)).toHaveLength(1);
  });

  it("replacing twice: neither old token works", async () => {
    const [t1] = await myFeed(ANN, true);
    const [t2] = (await runAs<Feed>(db, ANN, "select * from public.replace_calendar_token()")) as Feed[];
    const [t3] = (await runAs<Feed>(db, ANN, "select * from public.replace_calendar_token()")) as Feed[];
    expect(await feed(t1.token)).toBeNull();
    expect(await feed(t2.token)).toBeNull();
    expect(await feed(t3.token)).not.toBeNull();
  });

  it("a made-up or empty token returns nothing", async () => {
    await myFeed(ANN, true);
    expect(await feed("0".repeat(64))).toBeNull();
    expect(await feed("")).toBeNull();
  });
});

describe("only the owner's finished sessions", () => {
  it("Ann's feed has Ann's finished session only: not Bo's, not the one still running", async () => {
    const [mine] = await myFeed(ANN, true);
    const sessions = await feed(mine.token);
    expect(sessions?.map((s) => s.goal)).toEqual(["Ann finished"]);
    expect(sessions?.[0]).toMatchObject({ outcome: "hit", project_name: "Thesis" });
  });

  it("Bo's feed has Bo's only", async () => {
    await myFeed(ANN, true);
    const [bo] = await myFeed(BO, true);
    expect((await feed(bo.token))?.map((s) => s.goal)).toEqual(["Bo finished"]);
  });

  it("a feed with no finished sessions is empty, not missing", async () => {
    await db.exec(`update public.sessions set ended_at = null, end_reason = null where user_id = '${BO}'`);
    const [bo] = await myFeed(BO, true);
    expect(await feed(bo.token)).toEqual([]);
  });
});

describe("who can see tokens", () => {
  it("nobody reads the token table directly", async () => {
    await myFeed(ANN, true);
    expect(await runAs(db, ANN, "select * from public.calendar_feeds")).toMatch(/permission denied/);
    expect(await runAs(db, BO, "select * from public.calendar_feeds")).toMatch(/permission denied/);
    expect(await runAs(db, null, "select * from public.calendar_feeds")).toMatch(/permission denied/);
  });

  it("you only ever get your own token back", async () => {
    const [a] = await myFeed(ANN, true);
    const [b] = await myFeed(BO, true);
    expect(b.token).not.toBe(a.token);
    expect(await myFeed(BO, false)).toEqual([b]);
  });

  it("only the server (the feed function) can look up a feed by token", async () => {
    const [a] = await myFeed(ANN, true);
    const call = `select public.calendar_feed_sessions('${a.token}')`;
    expect(await runAs(db, BO, call)).toMatch(/permission denied/);
    expect(await runAs(db, null, call)).toMatch(/permission denied/);
    expect(await runAs(db, "service_role", call)).toHaveLength(1);
  });

  it("visitors can't make or replace a feed", async () => {
    expect(await runAs(db, null, "select * from public.my_calendar_feed(true)")).toMatch(/permission denied/);
    expect(await runAs(db, null, "select * from public.replace_calendar_token()")).toMatch(/permission denied/);
  });
});
