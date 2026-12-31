import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useStore } from "../useStore";
import { AvatarLink } from "./AvatarLink";

type Props = {
  current: "home" | "track" | "log" | "charts" | null; // which tab is highlighted (null = Settings)
  glass?: boolean; // see-through nav, for screens with color blobs
  border?: boolean; // thin line under the header
  right?: ReactNode; // right-hand slot
};

export function AppHeader({ current, glass = false, border = false, right }: Props) {
  const { running, guest } = useStore();
  const { pathname } = useLocation();
  const tabs = [
    { id: "home", label: "Home", to: "/" },
    { id: "track", label: "Track", to: running ? "/track/running" : "/track" },
    { id: "log", label: "Log", to: "/log" },
    { id: "charts", label: "Charts", to: "/charts" },
  ] as const;

  return (
    <div className={`wl-header${border ? " has-border" : ""}`}>
      <div className="wl-logo">Worklog</div>
      <nav className={`wl-nav${glass ? " is-glass" : ""}`} aria-label="Main">
        {tabs.map((t) => (
          <Link key={t.id} to={t.to} aria-current={t.id === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="wl-header-right">
        {right}
        <AvatarLink current={current === null} />
        {/* Not in the middle of a session: sign in once it's saved. */}
        {guest && !running && pathname !== "/finish" && (
          <Link to="/signin" state={{ from: pathname }} className="wl-header-signin">Sign in</Link>
        )}
      </div>
    </div>
  );
}

// The round button that cycles the blob palettes.
export function PaletteButton() {
  const { palette, nextPalette } = useStore();
  const c = (i: number) => `var(--blob-p${palette}-c${i})`;
  return (
    <button
      type="button"
      className="wl-palette-button"
      onClick={nextPalette}
      aria-label="New background colors"
      title="New colors"
      style={{ background: `linear-gradient(135deg, ${c(0)}, ${c(1)} 55%, ${c(2)})` }}
    />
  );
}
