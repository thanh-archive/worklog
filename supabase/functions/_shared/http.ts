// Small helpers shared by the Edge Functions.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

// Lets the web app (any origin, signed in with a bearer token, no cookies)
// call the functions from the browser.
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

export function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}. Set it with: npx supabase secrets set ${name}=...`);
  return value;
}

// A Supabase client with the service role: it can read and write every
// person's rows, so it's only ever used here, on the server.
export function adminClient(): SupabaseClient {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!key) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(env("SUPABASE_URL"), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// The signed-in person making this request, from their sign-in token
// (checked with Supabase Auth, so it can't be made up).
export async function signedInUser(req: Request, admin: SupabaseClient): Promise<{ id: string; email: string | null } | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email?.toLowerCase() ?? null };
}

// Compares two secrets without leaking how much of them matched.
export function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
