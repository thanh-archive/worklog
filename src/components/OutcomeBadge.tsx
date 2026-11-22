import type { CSSProperties } from "react";
import type { Outcome } from "../fakeData";

const OUTCOME_LABEL: Record<Outcome, string> = { hit: "Hit", partly: "Partly", missed: "Missed" };

export function OutcomeBadge({ outcome, style }: { outcome: Outcome | null; style?: CSSProperties }) {
  if (!outcome) return null;
  return <span className={`wl-badge is-${outcome}`} style={style}>{OUTCOME_LABEL[outcome]}</span>;
}
