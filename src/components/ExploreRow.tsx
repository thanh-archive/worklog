import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { DiceIcon } from "./DiceIcon";

// Home's Explore row (design/Home.html): "Explore" and the rest of the row
// open Surprise me; the ⓘ button right after "Explore" opens a small
// "What is Explore?" popover.
// The popover is drawn over the page (not inside the project list, which
// would cut it off), just under the row. It closes on Escape, on a click or
// tap outside, and if the page scrolls or resizes.
export function ExploreRow() {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const row = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  function toggle() {
    if (!open && row.current) {
      const r = row.current.getBoundingClientRect();
      setPlace({ top: r.bottom - 6, left: r.left + 12 });
    }
    setOpen((o) => !o);
  }

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!tip.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <div ref={row} className="wl-row wl-explore-row">
      <Link to="/surprise" className="wl-explore-link">
        <DiceIcon />
        <span className="wl-explore-name">Explore</span>
      </Link>
      <button
        ref={button}
        type="button"
        className={`wl-explore-info${open ? " is-open" : ""}`}
        onClick={toggle}
        aria-label="What is Explore?"
        aria-expanded={open}
        aria-controls="wl-explore-tip"
      >
        <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <line x1="10" y1="9" x2="10" y2="14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="10" cy="6.2" r="1" fill="currentColor" />
        </svg>
      </button>
      {/* The rest of the row: a second way into Surprise me for mouse and touch. */}
      <Link to="/surprise" className="wl-explore-rest" tabIndex={-1} aria-hidden="true" />
      {open &&
        createPortal(
          <div
            ref={tip}
            id="wl-explore-tip"
            role="dialog"
            aria-label="About Explore"
            className="wl-in wl-explore-tip"
            style={{ top: place.top, left: place.left }}
          >
            <div className="wl-explore-tip-title">What is Explore?</div>
            <p>Random questions you can look into :)</p>
            <p>
              Have one to add? Email <a href="mailto:thanhhoang.works@gmail.com">thanhhoang.works@gmail.com</a>
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}
