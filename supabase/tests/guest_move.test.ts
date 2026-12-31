// Copying work done without signing in into an account (data.ts
// moveGuestWork) and count_from_first_session.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const P = "00000000-0000-0000-0000-0000000000f1";
const S = "00000000-0000-0000-0000-000000000001";

let db: PGlite;
beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');
    update public.users set created_at = '2026-12-30T12:00:00Z';
  `);
});

const copy = `insert into public.sessions (id, project_id, goal, started_at, ended_at, last_ping_at, paused_seconds, outcome, end_reason)
  values ('${S}', '${P}', 'Draft', '2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z', 60, 'hit', 'stopped')
  on conflict (id) do nothing returning id`;
const created = async (id: string) => (await db.query<{ d: string }>(`select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as d from public.users where id = '${id}'`)).rows[0].d;

describe("copying a browser's work into an account", () => {
  it("keeps the original times, and a second try adds nothing", async () => {
    expect(await runAs(db, ANN, `insert into public.projects (id, name, created_at, finished_at) values ('${P}', 'Thesis', '2026-12-20T08:00:00Z', null) returning id`)).toHaveLength(1);
    expect(await runAs(db, ANN, copy)).toHaveLength(1);
    expect(await runAs(db, ANN, copy)).toHaveLength(0);
    expect((await db.query("select user_id, paused_seconds from public.sessions")).rows).toEqual([{ user_id: ANN, paused_seconds: 60 }]);
  });
});

describe("count_from_first_session", () => {
  it("moves only your own account's start back to your first session", async () => {
    await runAs(db, ANN, `insert into public.projects (id, name) values ('${P}', 'Thesis')`);
    await runAs(db, ANN, copy);
    expect(await runAs(db, ANN, "select public.count_from_first_session()")).toHaveLength(1);
    expect(await created(ANN)).toBe("2026-12-20");
    expect(await created(BO)).toBe("2026-12-30");
  });
  it("leaves it alone when there are no sessions, and visitors can't call it", async () => {
    await runAs(db, BO, "select public.count_from_first_session()");
    expect(await created(BO)).toBe("2026-12-30");
    expect(await runAs(db, null, "select public.count_from_first_session()")).toMatch(/permission denied/);
  });
});
