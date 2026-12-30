import type { CSSProperties } from "react";
import type { Session } from "../data";
import { formatHours, weekBars } from "../lib/stats";

type Props = {
  sessions: Session[];
  now: number;
  height: number; // whole chart height in px
  maxBar: number; // tallest bar in px
  showValues?: boolean; // hours above each bar (Recap)
  muted?: boolean; // all grey (First-Day)
};

// This week's hours, Sunday→Saturday. Today is darker; days still to come are grey.
export function WeekBars({ sessions, now, height, maxBar, showValues, muted }: Props) {
  const days = weekBars(sessions, now);
  const most = Math.max(...days.map((d) => d.seconds), 3600); // at least 1 hour tall
  const style = { height, "--bar-gap": showValues ? "6px" : "8px", "--bar-zero": showValues ? "var(--color-bar-zero)" : undefined } as CSSProperties;

  return (
    <div className="wl-bars" style={style}>
      {days.map((d, i) => {
        const h = d.future || d.seconds === 0 ? 4 : Math.max(4, Math.round((d.seconds / most) * maxBar));
        const cls = muted || d.future ? "is-future" : d.today ? "is-today" : d.seconds === 0 ? "is-zero-past" : "";
        return (
          <div key={i} className="wl-bar-col">
            {showValues && <div className="wl-bar-value">{d.future ? "" : formatHours(d.seconds)}</div>}
            <div className={`wl-bar ${cls}`} style={{ height: h }} />
            <div className="wl-bar-day">{d.label}</div>
          </div>
        );
      })}
    </div>
  );
}
