import { useState } from "react";
import { Blobs } from "../components/Blobs";
import { GoogleLogo } from "../components/GoogleLogo";
import { useAuth } from "../useAuth";
import "./signin.css";

// Shown instead of the app while signed out (design/Sign-In.html).
export function SignIn() {
  const { signInWithGoogle } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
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
          <div className="wl-signin-actions">
            <button type="button" className="wl-signin-google" onClick={signIn} disabled={busy} aria-busy={busy}>
              <GoogleLogo />
              Continue with Google
            </button>
          </div>
          {error && <p className="wl-signin-error" role="alert">Couldn’t sign in: {error}</p>}
        </main>
      </div>
    </div>
  );
}
