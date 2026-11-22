import type { CSSProperties } from "react";

// Four soft color blobs drifting in the top-right corner.
// Colors come from the --blob-pN-cM tokens in tokens.css.
export function Blobs({ palette, paused }: { palette: number; paused: boolean }) {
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

