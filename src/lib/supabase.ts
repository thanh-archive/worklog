import { createClient } from "@supabase/supabase-js";

// The one Supabase client for the whole app. Both values come from
// .env.local (and from Vercel's settings on the live site). They're safe in
// the browser: row-level security decides what each person can see.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.local, fill them in, and restart npm run dev.",
  );
}

export const supabase = createClient(url, key);

// For the one request sent while the tab closes (see endSessionOnClose in
// src/data.ts), which can't go through the client.
export const SUPABASE_URL: string = url;
export const SUPABASE_KEY: string = key;
