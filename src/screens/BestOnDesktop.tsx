import { useEffect, useState } from "react";
import { Blobs } from "../components/Blobs";
import "./bestondesktop.css";

// Shown instead of the app on phones and tablets, and on a computer when the
// window is narrower than 800px. Same look as the sign-in screen.
export function BestOnDesktop({ onComputer }: { onComputer: boolean }) {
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
          <h1 className="wl-narrow-line">{onComputer ? "Make this window wider to use Worklog." : "Worklog is designed for desktop."}</h1>
          {!onComputer && <p className="wl-narrow-sub">Open Worklog on your computer when you’re ready to start a session.</p>}
          {!onComputer && <div className="wl-narrow-actions">
            <button type="button" className="wl-signin-google wl-narrow-copy" onClick={copy}>
              {copied === "yes" ? "Copied" : "Copy link"}
            </button>
          </div>}
          {/* Clipboard blocked: show the link so it can be copied by hand. */}
          {copied === "failed" && <p className="wl-narrow-link" role="status">{link}</p>}
          <span className="wl-visually-hidden" role="status">{copied === "yes" ? "Link copied" : ""}</span>
        </main>
      </div>
    </div>
  );
}
