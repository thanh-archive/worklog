import { useState } from "react";
import { Link } from "react-router";
import { Blobs } from "../components/Blobs";
import { useAuth } from "../useAuth";
import "./signin.css";

// Shown instead of the app while signed out.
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
    <div className="wl-page is-display wl-signin-page">
      <Blobs />
      <main className="wl-signin">
        <h1 className="wl-signin-title">Worklog</h1>
        <p className="wl-signin-line">A focus tracker for work and learning.</p>
        <button type="button" className="wl-btn wl-btn-primary wl-signin-button" onClick={signIn} disabled={busy}>
          {busy ? "Opening Google…" : "Sign in with Google"}
        </button>
        {error && <p className="wl-signin-error" role="alert">Couldn’t sign in: {error}</p>}
      </main>
      <footer className="wl-signin-footer">
        <Link to="/privacy">Privacy</Link>
      </footer>
    </div>
  );
}
