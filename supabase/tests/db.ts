// A fresh database for each test: PGlite (Postgres inside Node) with every
// migration applied, except the schedule_* ones (PGlite has no pg_cron or
// pg_net). Supabase's own parts are stood in for:
//   - auth.users and auth.uid() (who's signed in)
//   - the anon, authenticated and service_role roles (with no table
//     permissions unless a migration grants them, as on the live project)
//   - vault.decrypted_secrets (a plain table here)
//   - net.http_post (records each call in net.calls instead of sending it)
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;

    create schema vault;
    create table vault.decrypted_secrets (name text primary key, decrypted_secret text);

    create schema net;
    create table net.calls (url text, headers jsonb, body jsonb, timeout_milliseconds int);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                  headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language sql as $$
        insert into net.calls values (url, headers, body, timeout_milliseconds);
        select 1::bigint;
      $$;
  `);
  for (const file of readdirSync(MIGRATIONS).sort()) {
    if (file.includes("_schedule_")) continue;
    await db.exec(readFileSync(join(MIGRATIONS, file), "utf8"));
  }
  return db;
}

// Run SQL as a signed-in person, a visitor (null) or the service role, then
// switch back. Returns the rows, or the error message.
export async function runAs<T>(db: PGlite, who: string | null | "service_role", sql: string): Promise<T[] | string> {
  const role = who === "service_role" ? "service_role" : who ? "authenticated" : "anon";
  const sub = who && who !== "service_role" ? who : "";
  await db.exec(`select set_config('request.jwt.claim.sub', '${sub}', false); set role ${role};`);
  try {
    return (await db.query<T>(sql)).rows;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec("reset role;");
  }
}
