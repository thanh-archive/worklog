/// <reference types="vite/client" />

// The settings the app reads from .env.local.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  // The GitHub App's URL name (github.com/apps/<this>). Not secret.
  readonly VITE_GITHUB_APP_SLUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
