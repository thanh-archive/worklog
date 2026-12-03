import { useEffect, useRef, useState } from "react";
import { Blobs } from "../components/Blobs";
import { GoogleLogo } from "../components/GoogleLogo";
import { GOOGLE_CLIENT_ID, loadGoogleIdentity, makeNonce } from "../lib/googleSignIn";
import { useAuth } from "../useAuth";
import "./signin.css";

// Shown instead of the app while signed out (design/Sign-In.html).
// Uses Google's own button, so Google's popup says "to continue to Worklog".
// If Google's script can't load, it falls back to our button, which signs in
// through Supabase's page instead.
export function SignIn() {
  const { signInWithGoogle, signInWithGoogleToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  const googleSlot = useRef<HTMLDivElement>(null);
  // The latest sign-in function, so Google's button is set up only once.
  const tokenSignIn = useRef(signInWithGoogleToken);
  useEffect(() => {
    tokenSignIn.current = signInWithGoogleToken;
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [id, nonce] = await Promise.all([loadGoogleIdentity(), makeNonce()]);
        if (cancelled || !googleSlot.current) return;
        id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: nonce.hashed,
          use_fedcm_for_button: true,
          itp_support: true,
          callback: async ({ credential }) => {
            setBusy(true);
            setError(null);
            const message = await tokenSignIn.current(credential, nonce.raw);
            // On success the auth listener swaps this screen for the app.
            if (message) {
              setError(message);
              setBusy(false);
            }
          },
        });
        id.renderButton(googleSlot.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "pill",
          logo_alignment: "left",
        });
      } catch {
        if (!cancelled) setFallback(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function signInByRedirect() {
    setBusy(true);
    setError(null);
    const message = await signInWithGoogle();
    // On success the browser is already leaving for Google.
    if (message) {
      setError(message);
      setBusy(false);
    }
  }

  return (
    <div className="wl-page is-display">
      <Blobs palette={0} />
      <div className="wl-page-content">
        <main className="wl-signin">
          <div className="wl-signin-name">
            <img src="/logo.svg" alt="" className="wl-signin-logo" />
            Worklog
          </div>
          <h1 className="wl-signin-line">A focus tracker for work and learning.</h1>
          <div className="wl-signin-actions" aria-busy={busy}>
            {fallback ? (
              <button type="button" className="wl-signin-google" onClick={signInByRedirect} disabled={busy}>
                <GoogleLogo />
                Continue with Google
              </button>
            ) : (
              <div ref={googleSlot} className="wl-signin-gsi" />
            )}
          </div>
          {busy && !fallback && <p className="wl-signin-status" role="status">Signing in…</p>}
          {error && <p className="wl-signin-error" role="alert">Couldn’t sign in: {error}</p>}
        </main>
      </div>
    </div>
  );
}
