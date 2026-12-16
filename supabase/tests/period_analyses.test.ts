// Tests for period_analyses and the daily limit (migration *_period_analyses.sql).
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";

let db: PGlite;
const as = <T>(who: string | null | "service_role", sql: string) => runAs<T>(db, who, sql);
const claim = (who: string, limit = 20) =>
  as<{ ok: boolean }>("service_role", `select public.claim_analysis_call('${who}', ${limit}) as ok`);

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');`);
  await as("service_role", `
    insert into public.period_analyses (user_id, period_type, period_start, input_hash, result)
    values ('${ANN}', 'W', '2026-12-07T05:00:00Z', 'abc', '{"headline": "x"}')
  `);
});

describe("period_analyses", () => {
  it("only the server can read or write analyses", async () => {
    expect(await as(ANN, "select * from public.period_analyses")).toMatch(/permission denied/);
    expect(await as(ANN, `insert into public.period_analyses (user_id, period_type, period_start, input_hash, result)
      values ('${ANN}', 'M', now(), 'h', '{}')`)).toMatch(/permission denied/);
    expect(await as(null, "select * from public.period_analyses")).toMatch(/permission denied/);
    expect(await as("service_role", "select input_hash from public.period_analyses")).toEqual([{ input_hash: "abc" }]);
  });

  it("keeps one analysis per person and period", async () => {
    expect(await as("service_role", `insert into public.period_analyses (user_id, period_type, period_start, input_hash, result)
      values ('${ANN}', 'W', '2026-12-07T05:00:00Z', 'def', '{}')`)).toMatch(/duplicate key/);
    expect(await as("service_role", `insert into public.period_analyses (user_id, period_type, period_start, input_hash, result)
      values ('${ANN}', 'X', now(), 'h', '{}')`)).toMatch(/check constraint/);
  });

  it("goes when the account goes", async () => {
    await db.exec(`delete from auth.users where id = '${ANN}'`);
    expect(await as("service_role", "select count(*)::int as n from public.period_analyses")).toEqual([{ n: 0 }]);
  });
});

describe("claim_analysis_call", () => {
  it("allows the limit, then says no, per person", async () => {
    for (let i = 0; i < 3; i++) expect(await claim(ANN, 3)).toEqual([{ ok: true }]);
    expect(await claim(ANN, 3)).toEqual([{ ok: false }]);
    expect(await claim(BO, 3)).toEqual([{ ok: true }]);
  });

  it("forgets calls older than a day", async () => {
    for (let i = 0; i < 3; i++) await claim(ANN, 3);
    await db.exec("update public.analysis_calls set created_at = now() - interval '25 hours'");
    expect(await claim(ANN, 3)).toEqual([{ ok: true }]);
  });

  it("people can't call it or see the counts", async () => {
    expect(await as(ANN, `select public.claim_analysis_call('${ANN}', 20)`)).toMatch(/permission denied/);
    expect(await as(ANN, "select * from public.analysis_calls")).toMatch(/permission denied/);
  });
});

describe("what analyze-period reads", () => {
  it("the server can read time zones, sessions and projects, but not change them", async () => {
    expect(await as("service_role", "select count(*)::int as n from public.users where id = '" + ANN + "'")).toEqual([{ n: 1 }]);
    expect(await as("service_role", "select count(*)::int as n from public.sessions")).toEqual([{ n: 0 }]);
    expect(await as("service_role", "select count(*)::int as n from public.projects")).toEqual([{ n: 0 }]);
    expect(await as("service_role", "update public.users set time_zone = 'Asia/Tokyo'")).toMatch(/permission denied/);
    expect(await as("service_role", "delete from public.sessions")).toMatch(/permission denied/);
  });
});

describe("work_type", () => {
  const PROJECT = "00000000-0000-0000-0000-0000000000d1";
  const SESSION = "00000000-0000-0000-0000-0000000000e1";
  beforeEach(async () => {
    await db.exec(`
      insert into public.projects (id, user_id, name) values ('${PROJECT}', '${ANN}', 'Thesis');
      insert into public.sessions (id, user_id, project_id, goal, started_at, ended_at)
        values ('${SESSION}', '${ANN}', '${PROJECT}', 'Draft', now() - interval '2 hours', now() - interval '1 hour');
    `);
  });

  it("the server can set it, to one of six kinds, and change nothing else", async () => {
    expect(await as("service_role", `update public.sessions set work_type = 'writing' where id = '${SESSION}' returning work_type`)).toEqual([{ work_type: "writing" }]);
    expect(await as("service_role", `update public.sessions set work_type = 'cooking' where id = '${SESSION}'`)).toMatch(/check constraint/);
    expect(await as("service_role", `update public.sessions set goal = 'x' where id = '${SESSION}'`)).toMatch(/permission denied/);
  });
});
