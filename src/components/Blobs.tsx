import type { CSSProperties } from "react";
import { useStore } from "../useStore";

// Four soft color blobs drifting in the top-right corner, in the current
// palette (or a fixed one, like the sign-in screen's).
export function Blobs({ paused = false, palette: fixed }: { paused?: boolean; palette?: number }) {
  const store = useStore();
  const palette = fixed ?? store.palette;
  return (
    <div className={`wl-blobs${paused ? " is-paused" : ""}`} aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className={`wl-blob wl-blob-${i}`}
          style={{ "--c": `var(--blob-p${palette}-c${i})` } as CSSProperties}
        />
      ))}
      <div className="wl-blob-fade" />
    </div>
  );
}
