// One-off: sort every existing session into a kind of work (work_type).
//
//   node scripts/backfill-work-types.mjs
//
// Needs the Supabase CLI logged in and linked (it reads the project's
// service role key with `supabase projects api-keys`; the key is only kept
// in memory). Calls the deployed classify-session function in batches of
// 25 until none are left. Safe to run again: it only touches sessions that
// don't have a kind yet.
import { execFileSync } from "node:child_process";

const REF = "rhzxcwsqqahkwirwdnmb";
const URL = `https://${REF}.supabase.co/functions/v1/classify-session`;

const keys = JSON.parse(execFileSync("npx", ["supabase", "projects", "api-keys", "--project-ref", REF, "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const key = keys.find((k) => k.name === "service_role")?.api_key;
if (!key) throw new Error("Couldn't read the service role key. Run `npx supabase login` first.");

let total = 0;
let skip = 0; // sessions that couldn't be sorted stay unsorted: step over them
for (;;) {
  const res = await fetch(URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "backfill", skip }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`classify-session answered ${res.status}: ${body.error ?? JSON.stringify(body)}`);
  total += body.done;
  skip += body.failed;
  console.log(`Sorted ${body.done} (${body.failed} couldn't be sorted). ${body.left} left.`);
  if (body.done + body.failed === 0 || body.left <= skip) break; // nothing left to try
}
console.log(`Done: ${total} sessions sorted, ${skip} left empty.`);
