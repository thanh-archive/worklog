import type { CSSProperties } from "react";
import { useStore } from "../useStore";

// Four soft color blobs drifting in the top-right corner, in the current palette.
export function Blobs({ paused = false }: { paused?: boolean }) {
  const { palette } = useStore();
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
