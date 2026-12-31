// The shared question list (migrations *_question_sync.sql and
// *_shared_questions.sql):
//   - everyone signed in reads the same list; only the server writes it
//   - each person's times_shown / last_shown_at live in question_views
//   - apply_question_sync never deletes and stops above 30% archived
//   - queue_question_syncs starts one sync, with its key from Vault
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const q = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

let db: PGlite;

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');`);
});

// `n` live questions in the shared list, ids q(1)…q(n).
async function seed(n: number) {
  for (let i = 1; i <= n; i++) {
    await db.exec(`insert into public.questions (id, text, topic) values ('${q(i)}', 'Question ${i}', 'T')`);
  }
}

type Applied = { status: string; added?: number; updated?: number; archived?: number; live?: number; archive?: number };
type Line = { source_key: string; source_text: string; source_heading?: string; question_id: string | null };
async function apply(opts: {
  adds?: { id?: string; text: string; topic: string; source_text?: string }[];
  updates?: unknown[];
  archives?: string[];
  lines?: Line[];
  removedLines?: string[];
  by?: string | null;
}): Promise<Applied> {
  const adds = (opts.adds ?? []).map((a) => ({ id: a.id ?? crypto.randomUUID(), source_text: a.text, ...a }));
  const res = await db.query<{ r: Applied }>(
    "select public.apply_question_sync('hash1', $1::jsonb, $2::jsonb, $3::uuid[], $4::jsonb, $5::text[], $6) as r",
    [JSON.stringify(adds), JSON.stringify(opts.updates ?? []), opts.archives ?? [], JSON.stringify(opts.lines ?? []), opts.removedLines ?? [], opts.by ?? null],
  );
  return res.rows[0].r;
}

const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;
const runs = async () => (await db.query<{ user_id: string | null; status: string; added: number; updated: number; archived: number; error: string | null }>(
  "select user_id, status, added, updated, archived, error from public.sync_runs order by finished_at, created_at",
)).rows;

describe("one shared list", () => {
  it("everyone signed in reads the same questions", async () => {
    await seed(3);
    expect(await runAs(db, ANN, "select count(*)::int as n from public.questions")).toEqual([{ n: 3 }]);
    expect(await runAs(db, BO, "select count(*)::int as n from public.questions")).toEqual([{ n: 3 }]);
  });

  it("visitors who aren't signed in read only the live questions", async () => {
    await seed(2);
    await db.exec(`update public.questions set archived_at = now() where id = '${q(2)}'`);
    expect(await runAs(db, null, "select id, text, topic, archived_at from public.questions order by created_at")).toEqual([
      { id: q(1), text: "Question 1", topic: "T", archived_at: null },
    ]);
  });

  it("visitors can't change questions or read anything else", async () => {
    await seed(1);
    for (const sql of [
      "insert into public.questions (text, topic) values ('x', 'T')",
      "update public.questions set text = 'x'",
      "delete from public.questions",
      "select * from public.users",
      "select * from public.projects",
      "select * from public.sessions",
      "select * from public.question_views",
    ]) expect(await runAs(db, null, sql), sql).toMatch(/permission denied/);
  });

  it("signed-in people can't add, change or delete questions", async () => {
    await seed(1);
    expect(await runAs(db, ANN, "insert into public.questions (text, topic) values ('Mine', 'T')")).toMatch(/permission denied/);
    expect(await runAs(db, ANN, `update public.questions set text = 'Changed' where id = '${q(1)}'`)).toMatch(/permission denied/);
    expect(await runAs(db, ANN, `delete from public.questions where id = '${q(1)}'`)).toMatch(/permission denied/);
    expect(await count("public.questions where text = 'Question 1'")).toBe(1);
  });

  it("the per-person GitHub settings are gone", async () => {
    const cols = (await db.query<{ c: string }>(
      "select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'users'",
    )).rows.map((r) => r.c);
    expect(cols).not.toContain("github_repo");
    expect(cols).not.toContain("github_installation_id");
    expect(cols).not.toContain("questions_path");
  });
});

describe("each person's own counts", () => {
  type View = { times_shown: number; shown: boolean };
  const views = (who: string) =>
    runAs<View>(db, who, `select times_shown, last_shown_at is not null as shown from public.question_views where question_id = '${q(1)}'`);

  it("mark_question_shown counts per person", async () => {
    await seed(1);
    await runAs(db, ANN, `select public.mark_question_shown('${q(1)}')`);
    await runAs(db, ANN, `select public.mark_question_shown('${q(1)}')`);
    await runAs(db, BO, `select public.mark_question_shown('${q(1)}')`);
    expect(await views(ANN)).toEqual([{ times_shown: 2, shown: true }]);
    expect(await views(BO)).toEqual([{ times_shown: 1, shown: true }]);
  });

  it("you see only your own counts and can't change someone else's", async () => {
    await seed(1);
    await runAs(db, BO, `select public.mark_question_shown('${q(1)}')`);
    expect(await views(ANN)).toEqual([]);
    await runAs(db, ANN, `update public.question_views set times_shown = 99`);
    expect(await views(BO)).toEqual([{ times_shown: 1, shown: true }]);
    expect(await runAs(db, ANN, `insert into public.question_views (user_id, question_id, times_shown) values ('${BO}', '${q(1)}', 5)`))
      .toMatch(/row-level security/);
  });
});

describe("never deletes", () => {
  it("archiving keeps the row and marks it archived", async () => {
    await seed(10);
    expect(await apply({ archives: [q(1)] })).toMatchObject({ status: "ok", archived: 1 });
    expect(await count("public.questions")).toBe(10);
    expect(await count(`public.questions where id = '${q(1)}' and archived_at is not null`)).toBe(1);
  });

  it("the row count never goes down, whatever the sync asks", async () => {
    await seed(10);
    await apply({ archives: [q(1), q(2), q(3)], updates: [{ id: q(4), text: "New wording", topic: "T" }] });
    expect(await count("public.questions")).toBe(10);
  });

  it("a question someone has seen keeps their count when it's archived", async () => {
    await seed(10);
    await runAs(db, ANN, `select public.mark_question_shown('${q(1)}')`);
    await apply({ archives: [q(1)] });
    expect(await count(`public.question_views where question_id = '${q(1)}'`)).toBe(1);
  });
});

describe("stops above 30% archived", () => {
  it("4 of 10 (40%): writes nothing and logs stopped_big_change", async () => {
    await seed(10);
    const r = await apply({
      archives: [q(1), q(2), q(3), q(4)],
      adds: [{ text: "Would be added", topic: "T" }],
      updates: [{ id: q(5), text: "Would be reworded", topic: "T" }],
    });
    expect(r).toMatchObject({ status: "stopped_big_change", live: 10, archive: 4 });
    expect(await count("public.questions where archived_at is not null")).toBe(0);
    expect(await count("public.questions where text in ('Would be added', 'Would be reworded')")).toBe(0);
    const [run] = await runs();
    expect(run.status).toBe("stopped_big_change");
    expect(run.error).toMatch(/4 of 10/);
  });

  it("exactly 30% (3 of 10) is allowed", async () => {
    await seed(10);
    expect(await apply({ archives: [q(1), q(2), q(3)] })).toMatchObject({ status: "ok", archived: 3 });
  });

  it("already-archived and unknown ids don't count toward the 30%", async () => {
    await seed(3);
    await db.exec(`update public.questions set archived_at = now() where id = '${q(3)}'`);
    // q(3) already archived, q(50) doesn't exist: only q(1) counts → 1 of 2 = 50% → stop
    expect((await apply({ archives: [q(1), q(3), q(50)] })).status).toBe("stopped_big_change");
    expect(await apply({ archives: [q(3), q(50)] })).toMatchObject({ status: "ok", archived: 0 });
  });

  it("with no live questions yet, adds always go through", async () => {
    expect(await apply({ adds: [{ text: "First question", topic: "T" }] })).toMatchObject({ status: "ok", added: 1 });
  });
});

describe("writes and logs", () => {
  it("adds, updates and archives in one go, and logs who pressed Sync now", async () => {
    await seed(10);
    const r = await apply({
      adds: [{ text: "New one", topic: "Fresh" }],
      updates: [{ id: q(2), text: "Reworded", topic: "T" }],
      archives: [q(3)],
      by: ANN,
    });
    expect(r).toMatchObject({ status: "ok", added: 1, updated: 1, archived: 1 });
    expect(await count("public.questions where text = 'New one' and topic = 'Fresh'")).toBe(1);
    expect(await count(`public.questions where id = '${q(2)}' and text = 'Reworded'`)).toBe(1);
    expect(await runs()).toEqual([{ user_id: ANN, status: "ok", added: 1, updated: 1, archived: 1, error: null }]);
  });

  it("the scheduled sync logs no person", async () => {
    await apply({ adds: [{ text: "A", topic: "T" }] });
    expect((await runs())[0].user_id).toBeNull();
  });
});

describe("source lines", () => {
  const line = (key: string, question_id: string | null) => ({ source_key: key, source_text: key, source_heading: "T", question_id });

  it("a new question keeps its original line next to the clean text", async () => {
    await apply({ adds: [{ id: q(1), text: "What is a moat?", topic: "VC", source_text: "- whats a moat??" }], lines: [line("- whats a moat??", q(1))] });
    expect((await db.query("select text, source_text from public.questions")).rows).toEqual([{ text: "What is a moat?", source_text: "- whats a moat??" }]);
    expect((await db.query("select source_key, question_id from public.question_lines")).rows).toEqual([{ source_key: "- whats a moat??", question_id: q(1) }]);
  });

  it("syncing the same lines again leaves the clean text alone", async () => {
    await apply({ adds: [{ id: q(1), text: "What is a moat?", topic: "VC" }], lines: [line("- moat", q(1))] });
    expect(await apply({ lines: [line("- moat", q(1))] })).toMatchObject({ status: "ok", added: 0, updated: 0, archived: 0 });
    expect(await count("public.questions where text = 'What is a moat?'")).toBe(1);
  });

  it("skipped lines are remembered; removed lines are forgotten (the question isn't deleted)", async () => {
    await seed(3); // so archiving one stays under the 30% stop
    await apply({ adds: [{ id: q(10), text: "A?", topic: "T" }], lines: [line("- a", q(10)), line("- buy milk", null)] });
    expect(await apply({ removedLines: ["- a"], archives: [q(10)] })).toMatchObject({ status: "ok", archived: 1 });
    expect((await db.query("select source_key, question_id from public.question_lines")).rows).toEqual([{ source_key: "- buy milk", question_id: null }]);
    expect(await count(`public.questions where id = '${q(10)}' and archived_at is not null`)).toBe(1);
  });

  it("a line pointing at a made-up question is remembered as skipped, not an error", async () => {
    expect((await apply({ lines: [line("- x", q(77))] })).status).toBe("ok");
    expect((await db.query("select question_id from public.question_lines")).rows).toEqual([{ question_id: null }]);
  });

  it("nobody but the server reads the remembered lines", async () => {
    expect(await runAs(db, ANN, "select * from public.question_lines")).toMatch(/permission denied/);
  });
});

describe("who can run what", () => {
  it("only the service role writes the list", async () => {
    const call = "select public.apply_question_sync('h', '[]', '[]', '{}', '[]', '{}')";
    expect(await runAs(db, ANN, call)).toMatch(/permission denied/);
    expect(await runAs(db, null, call)).toMatch(/permission denied/);
    expect(await runAs(db, "service_role", call)).toEqual([expect.anything()]);
    expect(await runAs(db, ANN, "select public.queue_question_syncs()")).toMatch(/permission denied/);
  });

  it("the sync function's role can read the questions and the log, and write the log", async () => {
    await seed(1);
    expect(await runAs(db, "service_role", "select count(*)::int as n from public.questions")).toEqual([{ n: 1 }]);
    expect(await runAs(db, "service_role", "insert into public.sync_runs (status) values ('no_change') returning status")).toEqual([{ status: "no_change" }]);
    expect(await runAs(db, "service_role", "select status from public.sync_runs")).toEqual([{ status: "no_change" }]);
  });

  it("nobody reads the sync log directly", async () => {
    await apply({ adds: [{ text: "A", topic: "T" }], by: ANN });
    expect(await runAs(db, ANN, "select * from public.sync_runs")).toMatch(/permission denied/);
  });
});

describe("queue_question_syncs (the every-2-days job)", () => {
  it("does nothing until both Vault keys are set", async () => {
    expect((await db.query<{ n: number }>("select public.queue_question_syncs() as n")).rows[0].n).toBe(0);
    expect(await count("net.calls")).toBe(0);
  });

  it("starts one sync, with the key from Vault", async () => {
    await db.exec(`
      insert into vault.decrypted_secrets values
        ('sync_questions_url', 'https://example.test/functions/v1/sync-questions'),
        ('sync_cron_secret', 'the-key');
    `);
    expect((await db.query<{ n: number }>("select public.queue_question_syncs() as n")).rows[0].n).toBe(1);
    const calls = (await db.query<{ url: string; headers: Record<string, string>; body: unknown }>("select * from net.calls")).rows;
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://example.test/functions/v1/sync-questions");
    expect(calls[0].headers["x-sync-secret"]).toBe("the-key");
    expect(calls[0].body).toEqual({ scheduled: true });
  });
});
