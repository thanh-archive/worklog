import { useEffect, useRef, useState } from "react";
import { CONTACT_EMAIL } from "../lib/contact";

// "Contact developer" (design/Contact-Developer.html): a grey pill that
// copies the developer's email. Copied: green check + "Email copied" and the
// address beside it, for 2 seconds. Copy blocked by the browser: the address
// stays beside it so it can be selected by hand. Usable anywhere.
export function ContactDeveloper() {
  const [state, setState] = useState<"idle" | "copied" | "blocked">("idle");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    window.clearTimeout(timer.current);
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(CONTACT_EMAIL);
    } catch {
      setState("blocked"); // stays until the next click: they may be selecting it
      return;
    }
    setState("copied");
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  }

  const copied = state === "copied";
  return (
    <div className="wl-contact">
      <button type="button" className={`wl-contact-btn${copied ? " is-copied" : ""}`} onClick={copy}>
        {copied ? <CheckIcon /> : <MailIcon />}
        <span>{copied ? "Email copied" : "Contact developer"}</span>
      </button>
      {/* Read out by screen readers whenever its text changes. */}
      <div role="status" aria-live="polite" className="wl-contact-status">
        {copied && (
          <span className="wl-contact-in">
            <span className="wl-visually-hidden">Email copied: </span>
            {CONTACT_EMAIL}
          </span>
        )}
        {state === "blocked" && (
          <span className="wl-contact-in wl-contact-select">
            <span className="wl-visually-hidden">Couldn’t copy. The email is </span>
            {CONTACT_EMAIL}
          </span>
        )}
      </div>
    </div>
  );
}

function MailIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2.5" y="4.5" width="15" height="11" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.5 6l6.5 5 6.5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
