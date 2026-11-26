import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { NARROW_WIDTH, useWindowWidth } from "../lib/viewport";
import { BestOnDesktop } from "../screens/BestOnDesktop";

const KEY = "wl-continue-narrow";

// Below 800px wide, show "best on desktop" instead of the app. Decided by
// the window's width, not the device, so a narrowed laptop window gets it
// too. /privacy always shows normally.
//
// Only the screen is swapped: the store (and its heartbeat) sits above this,
// so a running session keeps going while the window is narrow, and widening
// the window brings the timer straight back.
export function DesktopOnly({ children }: { children: ReactNode }) {
  const width = useWindowWidth();
  const { pathname } = useLocation();
  const [continued, setContinued] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });

  function continueAnyway() {
    setContinued(true);
    try {
      sessionStorage.setItem(KEY, "1"); // for this tab, survives a refresh
    } catch {
      // Storage blocked: it still works until the tab is closed or refreshed.
    }
  }

  if (width < NARROW_WIDTH && !continued && pathname !== "/privacy") {
    return <BestOnDesktop onContinue={continueAnyway} />;
  }
  return children;
}
