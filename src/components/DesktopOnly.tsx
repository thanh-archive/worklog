import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { isPhoneOrTablet, NARROW_WIDTH, useWindowWidth } from "../lib/viewport";
import { BestOnDesktop } from "../screens/BestOnDesktop";

const PHONE_OR_TABLET = isPhoneOrTablet(navigator.userAgent, navigator.maxTouchPoints);

// Worklog only runs on a computer, in a window at least 800px wide. Phones
// and tablets are refused at any width, with no way past. /privacy always
// shows normally.
//
// Only the screen is swapped: the store (and its heartbeat) sits above this,
// so on a computer a running session keeps going while the window is narrow,
// and widening it brings the timer straight back.
export function DesktopOnly({ children }: { children: ReactNode }) {
  const width = useWindowWidth();
  const { pathname } = useLocation();
  if (pathname === "/privacy") return children;
  if (PHONE_OR_TABLET || width < NARROW_WIDTH) return <BestOnDesktop onComputer={!PHONE_OR_TABLET} />;
  return children;
}
