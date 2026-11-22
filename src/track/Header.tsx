// The small round button that shows the current palette as a gradient.
function paletteDot(palette: number): string {
  const c = (i: number) => `var(--blob-p${palette}-c${i})`;
  return `linear-gradient(135deg, ${c(0)}, ${c(1)} 55%, ${c(2)})`;
}

// Home and Log aren't built yet, so they show but don't link anywhere.
export function Header({ palette, onNextPalette }: { palette: number; onNextPalette: () => void }) {
  return (
    <div className="wl-header">
      <div className="wl-logo">Worklog</div>
      <nav className="wl-nav" aria-label="Main">
        <span className="wl-nav-item" title="Not built yet">Home</span>
        <span className="wl-nav-item" aria-current="page">Track</span>
        <span className="wl-nav-item" title="Not built yet">Log</span>
      </nav>
      <div className="wl-header-right">
        <button
          type="button"
          className="wl-palette-button"
          onClick={onNextPalette}
          aria-label="New background colors"
          title="New colors"
          style={{ background: paletteDot(palette) }}
        />
      </div>
    </div>
  );
}
