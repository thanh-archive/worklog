// Google's own "Sign in with Google" button (Google Identity Services).
// Google gives this page an ID token directly, and Supabase checks it
// (supabase.auth.signInWithIdToken). Because the sign-in happens on our own
// page, Google's popup says "to continue to Worklog" instead of showing the
// Supabase project address.

// The OAuth client "Worklog" in Google Cloud. Not a secret: it ships in the
// page either way. Its Authorized JavaScript origins must list every site
// this runs on (worklog.thanhwrites.net, http://localhost:5173).
export const GOOGLE_CLIENT_ID =
  "552864129206-5od8o6mqt6981su0tg2llf9fq85m970u.apps.googleusercontent.com";

const SCRIPT_URL = "https://accounts.google.com/gsi/client";

type CredentialResponse = { credential: string };
type ButtonOptions = {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number;
};
type GoogleId = {
  initialize(options: {
    client_id: string;
    callback: (response: CredentialResponse) => void;
    nonce?: string;
    use_fedcm_for_button?: boolean;
    itp_support?: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: ButtonOptions): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<GoogleId> | null = null;

// Loads Google's script once. Rejects if it's blocked (an ad blocker, or
// no network), so the sign-in screen can fall back to the old button.
export function loadGoogleIdentity(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in didn’t load."));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Google sign-in didn’t load."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

// A fresh nonce: Google puts the hashed one in the token, Supabase checks
// it against the raw one, so a token can't be replayed.
export async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = btoa(String.fromCharCode(...bytes));
  return { raw, hashed: await sha256Hex(raw) };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
