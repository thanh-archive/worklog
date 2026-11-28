import { useEffect, useState } from "react";
import { Blobs } from "../components/Blobs";
import "./bestondesktop.css";

// Shown instead of the app when the window is narrower than 800px (phones,
// very narrow windows). Same look as the sign-in screen.
export function BestOnDesktop({ onContinue }: { onContinue: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const link = window.location.origin;

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="wl-page is-display">
      <Blobs palette={0} />
      <div className="wl-page-content">
        <main className="wl-narrow">
          <div className="wl-signin-name">Worklog</div>
          <h1 className="wl-narrow-line">Worklog works best on a computer.</h1>
          <p className="wl-narrow-sub">Open it on your laptop to track your sessions.</p>
          <div className="wl-narrow-actions">
            <button type="button" className="wl-signin-google wl-narrow-copy" onClick={copy}>
              {copied === "yes" ? "Copied" : "Copy link"}
            </button>
            <button type="button" className="wl-narrow-continue" onClick={onContinue}>
              Continue anyway
            </button>
          </div>
          {/* Clipboard blocked: show the link so it can be copied by hand. */}
          {copied === "failed" && <p className="wl-narrow-link" role="status">{link}</p>}
          <span className="wl-visually-hidden" role="status">{copied === "yes" ? "Link copied" : ""}</span>
        </main>
      </div>
    </div>
  );
}
