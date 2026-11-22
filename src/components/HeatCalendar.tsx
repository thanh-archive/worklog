import type { CSSProperties, ReactNode } from "react";
import type { Session } from "../fakeData";
import { calendarWeeks, dayKey, heatLevel, monthLabels, secondsByDay, type CalendarDay } from "../lib/stats";

type Props = {
  sessions: Session[];
  now: number;
  weeks: number;
  cell: number; // square size in px
  gap: number;
  radius: number;
  showMonths?: boolean;
  showLegend?: boolean;
  // Lets a screen style or decorate single squares (e.g. today's pop on Saved).
  renderCell?: (day: CalendarDay, level: number) => ReactNode;
  columnStyle?: (index: number) => CSSProperties;
  cellClassName?: (day: CalendarDay) => string;
};

// The activity calendar: one column per week, Sunday at the top.
export function HeatCalendar({ sessions, now, weeks, cell, gap, radius, showMonths, showLegend, renderCell, columnStyle, cellClassName }: Props) {
  const columns = calendarWeeks(now, weeks);
  const byDay = secondsByDay(sessions);
  const vars = { "--weeks": weeks, "--cell": `${cell}px`, "--cell-gap": `${gap}px`, "--cell-radius": `${radius}px` } as CSSProperties;

  return (
    <div className="wl-cal" style={vars}>
      {showMonths && (
        <div className="wl-cal-months" aria-hidden="true">
          {monthLabels(columns).map((m, i) => (
            <div key={i} className="wl-cal-month">{m}</div>
          ))}
        </div>
      )}
      <div className="wl-cal-grid" role="img" aria-label={`Activity for the last ${weeks} weeks`}>
        {columns.map((col, i) => (
          <div key={i} className="wl-cal-col" style={columnStyle?.(i)}>
            {col.map((day) => {
              const level = heatLevel(byDay.get(dayKey(day.start)) ?? 0);
              const cls = day.future ? "wl-heat-future" : `wl-heat-${level}`;
              return (
                <div key={day.start} className={`wl-cal-cell ${cls} ${cellClassName?.(day) ?? ""}`}>
                  {renderCell?.(day, level)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {showLegend && (
        <div className="wl-cal-legend" aria-hidden="true">
          <span style={{ marginRight: 4 }}>Less</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`swatch wl-heat-${l}`} />
          ))}
          <span style={{ marginLeft: 4 }}>More</span>
        </div>
      )}
    </div>
  );
}
