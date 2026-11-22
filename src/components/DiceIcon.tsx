// The dice icon from the design, used for Explore and Shuffle.
export function DiceIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="2" y="2" width="24" height="24" rx="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="9" cy="9" r="2.4" fill="currentColor" />
      <circle cx="14" cy="14" r="2.4" fill="currentColor" />
      <circle cx="19" cy="19" r="2.4" fill="currentColor" />
    </svg>
  );
}
