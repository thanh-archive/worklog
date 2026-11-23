// Guardrails enforced by the database (migration *_question_sync.sql):
// apply_question_sync never deletes and stops above 30% archived; only the
// service role may call it; queue_question_syncs starts one sync per
// connected person using keys from Vault.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, runAs } from "./db";

const ANN = "00000000-0000-0000-0000-00000000000a";
const BO = "00000000-0000-0000-0000-00000000000b";
const q = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

let db: PGlite;

beforeEach(async () => {
  db = await freshDb();
  await db.exec(`
    insert into auth.users values ('${ANN}', 'ann@example.test', '{}'), ('${BO}', 'bo@example.test', '{}');
  `);
});

// Give Ann `n` live questions (ids q(1)…q(n)), and Bo one (q(99)).
async function seed(n: number) {
  for (let i = 1; i <= n; i++) {
    await db.exec(`insert into public.questions (id, user_id, text, topic) values ('${q(i)}', '${ANN}', 'Question ${i}', 'T')`);
  }
  await db.exec(`insert into public.questions (id, user_id, text, topic) values ('${q(99)}', '${BO}', 'Bo''s question', 'T')`);
}

type Applied = { status: string; added?: number; updated?: number; archived?: number; live?: number; archive?: number };
async function apply(opts: { adds?: unknown[]; updates?: unknown[]; archives?: string[]; user?: string }): Promise<Applied> {
  const res = await db.query<{ r: Applied }>(
    "select public.apply_question_sync($1, 'hash1', $2::jsonb, $3::jsonb, $4::uuid[]) as r",
    [opts.user ?? ANN, JSON.stringify(opts.adds ?? []), JSON.stringify(opts.updates ?? []), opts.archives ?? []],
  );
  return res.rows[0].r;
}

const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;
const runs = async () => (await db.query<{ status: string; added: number; updated: number; archived: number; error: string | null }>(
  "select status, added, updated, archived, error from public.sync_runs order by finished_at, created_at",
)).rows;

describe("never deletes", () => {
  it("archiving keeps the row (with its history) and marks it archived", async () => {
    await seed(10);
    expect(await apply({ archives: [q(1)] })).toMatchObject({ status: "ok", archived: 1 });
    expect(await count("public.questions")).toBe(11); // nothing removed
    expect(await count(`public.questions where id = '${q(1)}' and archived_at is not null`)).toBe(1);
  });

  it("the row count never goes down, whatever the sync asks", async () => {
    await seed(10);
    await apply({ archives: [q(1), q(2), q(3)], updates: [{ id: q(4), text: "New wording", topic: "T" }] });
    expect(await count("public.questions")).toBe(11);
  });

  it("signed-in people can't delete questions either (no delete permission)", async () => {
    await seed(1);
    expect(await runAs(db, ANN, `delete from public.questions where id = '${q(1)}'`)).toMatch(/permission denied/);
    expect(await count("public.questions")).toBe(2);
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

  it("counts only the person's own live questions: other ids don't push it over", async () => {
    await seed(3);
    await db.exec(`update public.questions set archived_at = now() where id = '${q(3)}'`); // already archived
    // q(99) is Bo's, q(3) is already archived, q(50) doesn't exist: only q(1) counts → 1 of 2 = 50% → stop
    expect((await apply({ archives: [q(1), q(3), q(50), q(99)] })).status).toBe("stopped_big_change");
    // just q(99) and q(3): 0 of 2 → ok, and Bo's question is untouched
    expect(await apply({ archives: [q(99), q(3)] })).toMatchObject({ status: "ok", archived: 0 });
    expect(await count(`public.questions where id = '${q(99)}' and archived_at is null`)).toBe(1);
  });

  it("with no live questions yet, adds always go through", async () => {
    expect(await apply({ adds: [{ text: "First question", topic: "T" }] })).toMatchObject({ status: "ok", added: 1 });
  });
});

describe("writes and logs", () => {
  it("adds, updates and archives in one go, and logs an ok run with the counts", async () => {
    await seed(10);
    const r = await apply({
      adds: [{ text: "New one", topic: "Fresh" }],
      updates: [{ id: q(2), text: "Reworded", topic: "T" }],
      archives: [q(3)],
    });
    expect(r).toMatchObject({ status: "ok", added: 1, updated: 1, archived: 1 });
    expect(await count(`public.questions where user_id = '${ANN}' and text = 'New one' and topic = 'Fresh'`)).toBe(1);
    expect(await count(`public.questions where id = '${q(2)}' and text = 'Reworded'`)).toBe(1);
    expect(await runs()).toEqual([{ status: "ok", added: 1, updated: 1, archived: 1, error: null }]);
  });

  it("can't update someone else's question", async () => {
    await seed(1);
    expect(await apply({ updates: [{ id: q(99), text: "Hacked", topic: "T" }] })).toMatchObject({ updated: 0 });
    expect(await count(`public.questions where id = '${q(99)}' and text = 'Bo''s question'`)).toBe(1);
  });
});

describe("who can run it", () => {
  it("only the service role (the sync function), not signed-in people or visitors", async () => {
    const call = `select public.apply_question_sync('${ANN}', 'h', '[]', '[]', '{}')`;
    expect(await runAs(db, ANN, call)).toMatch(/permission denied/);
    expect(await runAs(db, null, call)).toMatch(/permission denied/);
    expect(await runAs(db, "service_role", call)).toEqual([expect.anything()]);
    expect(await runAs(db, ANN, "select public.queue_question_syncs()")).toMatch(/permission denied/);
  });

  it("people can set their own repo, but not the installation id", async () => {
    expect(await runAs(db, ANN, "update public.users set github_repo = 'ann/vault' returning github_repo")).toEqual([{ github_repo: "ann/vault" }]);
    expect(await runAs(db, ANN, "update public.users set github_installation_id = 1")).toMatch(/permission denied/);
    expect(await runAs(db, ANN, "update public.users set github_repo = 'not a repo'")).toMatch(/users_github_repo_format/);
    expect(await runAs(db, ANN, "update public.users set questions_path = '../secrets.md'")).toMatch(/users_questions_path_format/);
  });
});

describe("queue_question_syncs (the every-2-days job)", () => {
  it("does nothing until both Vault keys are set", async () => {
    expect((await db.query<{ n: number }>("select public.queue_question_syncs() as n")).rows[0].n).toBe(0);
    expect(await count("net.calls")).toBe(0);
  });

  it("calls the sync function once per connected person, with the key from Vault", async () => {
    await db.exec(`
      insert into vault.decrypted_secrets values
        ('sync_questions_url', 'https://example.test/functions/v1/sync-questions'),
        ('sync_cron_secret', 'the-key');
      update public.users set github_installation_id = 7, github_repo = 'ann/vault' where id = '${ANN}';
      update public.users set github_installation_id = 8 where id = '${BO}';  -- no repo yet: skipped
    `);
    expect((await db.query<{ n: number }>("select public.queue_question_syncs() as n")).rows[0].n).toBe(1);
    const calls = (await db.query<{ url: string; headers: Record<string, string>; body: { user_id: string } }>("select * from net.calls")).rows;
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://example.test/functions/v1/sync-questions");
    expect(calls[0].headers["x-sync-secret"]).toBe("the-key");
    expect(calls[0].body).toEqual({ user_id: ANN });
  });
});
