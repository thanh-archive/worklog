// Window and element sizes, for layouts that change with the window.
import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";

// The window width the big type was designed at. At this width and wider,
// big type is full size; narrower, it shrinks, down to 60%.
// Keep in step with the clamp() sizes in styles/tokens.css.
export const DESIGN_WIDTH = 1440;
export const MIN_TYPE_SCALE = 0.6;

// Below this width the app shows the "only on a computer" screen.
export const NARROW_WIDTH = 800;

// Phones and tablets, at any width. iPads say they're Macs, but no Mac has a
// touch screen.
export function isPhoneOrTablet(userAgent: string, maxTouchPoints: number): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

// The window's width in px; re-renders when the window is resized.
export function useWindowWidth(): number {
  return useSyncExternalStore(subscribe, () => window.innerWidth);
}

// How much big type is scaled right now (0.6 to 1). Matches the CSS clamp().
export function typeScale(windowWidth: number): number {
  return Math.min(1, Math.max(MIN_TYPE_SCALE, windowWidth / DESIGN_WIDTH));
}

// An element's width in px (0 until it has been measured).
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
