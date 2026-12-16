// Tests for calendar_sources (migration *_calendar_sources.sql): the secret
// links people connect for the analysis.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const ANN_CAL = "00000000-0000-0000-0000-0000000000c1";
const BO_CAL = "00000000-0000-0000-0000-0000000000c2";
const LINK = "https://calendar.google.com/calendar/ical/ann%40example.test/private-abc/basic.ics";

let db: PGlite;
const as = <T>(who: string | null | "service_role", sql: string) => runAs<T>(db, who, sql);

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');`);
  await as("service_role", `
    insert into public.calendar_sources (id, user_id, url) values
      ('${ANN_CAL}', '${ANN}', '${LINK}'),
      ('${BO_CAL}', '${BO}', 'https://outlook.office365.com/owa/calendar/bo/reachcalendar.ics')
  `);
});

describe("calendar_sources", () => {
  it("you see your own calendars' id and date, and nobody else's", async () => {
    const rows = await as<{ id: string }>(ANN, "select id, created_at from public.calendar_sources");
    expect(Array.isArray(rows) && rows.map((r) => r.id)).toEqual([ANN_CAL]);
  });

  it("you can never read a link, not even your own", async () => {
    expect(await as(ANN, "select url from public.calendar_sources")).toMatch(/permission denied/);
    expect(await as(ANN, "select * from public.calendar_sources")).toMatch(/permission denied/);
    expect(await as(ANN, "select user_id from public.calendar_sources")).toMatch(/permission denied/);
  });

  it("only the server can read links", async () => {
    expect(await as("service_role", `select url from public.calendar_sources where id = '${ANN_CAL}'`)).toEqual([{ url: LINK }]);
  });

  it("you can't add or change a calendar yourself (only save-calendar can)", async () => {
    expect(await as(ANN, `insert into public.calendar_sources (user_id, url) values ('${ANN}', '${LINK}2')`)).toMatch(/permission denied/);
    expect(await as(ANN, `update public.calendar_sources set created_at = now() where id = '${ANN_CAL}'`)).toMatch(/permission denied/);
  });

  it("you can remove your own calendar, not someone else's", async () => {
    await as(ANN, `delete from public.calendar_sources where id = '${BO_CAL}'`);
    await as(ANN, `delete from public.calendar_sources where id = '${ANN_CAL}'`);
    const left = await as<{ id: string }>("service_role", "select id from public.calendar_sources order by id");
    expect(left).toEqual([{ id: BO_CAL }]);
  });

  it("visitors who aren't signed in get nothing", async () => {
    expect(await as(null, "select id from public.calendar_sources")).toMatch(/permission denied/);
  });

  it("holds at most 5 calendars per person", async () => {
    await as("service_role", `insert into public.calendar_sources (user_id, url) values
      ('${ANN}', '${LINK}?2'), ('${ANN}', '${LINK}?3'), ('${ANN}', '${LINK}?4'), ('${ANN}', '${LINK}?5')`);
    expect(await as("service_role", `insert into public.calendar_sources (user_id, url) values ('${ANN}', '${LINK}?6')`))
      .toMatch(/up to 5 calendars/);
    // Bo has his own limit.
    expect(await as("service_role", `insert into public.calendar_sources (user_id, url) values ('${BO}', '${LINK}?b2') returning id`)).toHaveLength(1);
  });

  it("only stores https links, once each", async () => {
    expect(await as("service_role", `insert into public.calendar_sources (user_id, url) values ('${BO}', 'http://calendar.google.com/x.ics')`)).toMatch(/check constraint/);
    expect(await as("service_role", `insert into public.calendar_sources (user_id, url) values ('${ANN}', '${LINK}')`)).toMatch(/duplicate key/);
  });

  it("goes when the account is deleted", async () => {
    await db.exec(`delete from public.users where id = '${ANN}'`);
    expect(await as("service_role", `select id from public.calendar_sources where id = '${ANN_CAL}'`)).toEqual([]);
  });
});
