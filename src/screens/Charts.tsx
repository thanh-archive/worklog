import { Link, useSearchParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import {
  EXPLORE_KEY, PERIOD_KINDS, averageOf, barSeconds, comparisonWindow, getPeriod, maxOffset, percentChange, totalsBetween,
  type Period, type PeriodKind, type Totals,
} from "../lib/periods";
import { useNow, useStore } from "../useStore";
import "./charts.css";

// Charts (design/charts/Charts-Time.html, Charts-Projects.html).
// /charts?view=projects&period=M&back=2: the tab, the period kind and how
// many periods back. Switching tabs keeps the period.
export function Charts() {
  const { sessions, projects, account } = useStore();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();

  const view = params.get("view") === "projects" ? "projects" : "time";
  const kind = (PERIOD_KINDS as string[]).includes(params.get("period") ?? "") ? (params.get("period") as PeriodKind) : "W";
  const createdAt = Math.min(account?.createdAt ?? now, now);
  const oldest = maxOffset(kind, now, createdAt);
  const back = Math.min(oldest, Math.max(0, Math.floor(Number(params.get("back")) || 0)));

  const period = getPeriod(kind, now, back);
  const current = totalsBetween(sessions, period.start, period.end);
  const compared = comparisonWindow(period, now, createdAt);
  const previous = compared ? totalsBetween(sessions, compared.start, compared.end) : null;

  // Change one setting in the address, keeping the others.
  const href = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const q = next.toString();
    return q ? `/charts?${q}` : "/charts";
  };
  const step = (b: number) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (b === 0) next.delete("back");
    else next.set("back", String(b));
    return next;
  }, { replace: true });
  const pick = (k: PeriodKind) => setParams((p) => {
    const next = new URLSearchParams(p);
    next.set("period", k);
    next.delete("back"); // a new period kind starts at the current one
    return next;
  }, { replace: true });

  return (
    <div className="wl-page">
      <AppHeader current="charts" border />
      <main className="wl-charts">
        <div className="wl-charts-col">
          <div className="wl-charts-top">
            <nav aria-label="Charts" className="wl-charts-tabs">
              <Link to={href({ view: null })} replace aria-current={view === "time" ? "page" : undefined}>Time</Link>
              <Link to={href({ view: "projects" })} replace aria-current={view === "projects" ? "page" : undefined}>Projects</Link>
            </nav>
            <div role="group" aria-label="Period" className="wl-charts-periods">
              {PERIOD_KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={k === kind} onClick={() => pick(k)}>{k}</button>
              ))}
            </div>
          </div>

          <div className="wl-charts-title">
            <h1>{period.label}</h1>
            <div className="wl-charts-steps">
              <button type="button" aria-label="Earlier" disabled={back >= oldest} onClick={() => step(back + 1)}>
                <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M9 2.5L4.5 7 9 11.5" /></svg>
              </button>
              <button type="button" aria-label="Later" disabled={back <= 0} onClick={() => step(back - 1)}>
                <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M5 2.5L9.5 7 5 11.5" /></svg>
              </button>
            </div>
          </div>

          {view === "time" ? (
            <TimeView period={period} current={current} previous={previous} values={barSeconds(sessions, period)} />
          ) : (
            <ProjectsView
              period={period}
              current={current}
              previous={previous}
              nameOf={(key) => (key === EXPLORE_KEY ? "Explore" : projects.find((p) => p.id === key)?.name ?? "Project")}
            />
          )}
        </div>
      </main>
    </div>
  );
}

// 15.1h · 0.0h · 486h (one decimal below 100, like the designs)
function fh(seconds: number): string {
  const h = seconds / 3600;
  return h >= 100 ? `${Math.round(h)}h` : `${h.toFixed(1)}h`;
}

const LAST: Record<PeriodKind, string> = { W: "last week", M: "last month", "6M": "the 6 months before", Y: "last year" };
const PREVIOUS: Record<PeriodKind, string> = { W: "previous week", M: "previous month", "6M": "previous 6 months", Y: "previous year" };

// "↑ 5%" + "from 15.1h last week" · "from 9.2h at this point last month"
function ChangeLine({ current, previous, format, period }: {
  current: number;
  previous: number | null;
  format: (v: number) => string;
  period: Period;
}) {
  const pct = percentChange(current, previous);
  if (pct === null || previous === null) return <div className="wl-charts-change"><span className="wl-charts-from">no earlier data</span></div>;
  const arrow = pct > 0 ? `↑ ${pct}%` : pct < 0 ? `↓ ${-pct}%` : "No change";
  return (
    <div className="wl-charts-change">
      <span className={`wl-charts-pct${pct > 0 ? " is-up" : ""}`}>{arrow}</span>{" "}
      <span className="wl-charts-from">from {format(previous)} {period.partial ? "at this point " : ""}{LAST[period.kind]}</span>
    </div>
  );
}

function TimeView({ period, current, previous, values }: {
  period: Period;
  current: Totals;
  previous: Totals | null;
  values: (number | null)[]; // seconds per bar, null = still to come
}) {
  const real = values.filter((v): v is number => v !== null);
  const max = Math.max(...real, 360); // at least 0.1h, so empty charts don't divide by 0
  const showValues = period.bars.length <= 12;
  const plot = showValues ? 170 : 190; // px of the 200px chart the tallest bar uses (room for values on top)
  const average = averageOf(values);
  const n = period.bars.length;
  const density = n > 20 ? "is-dense" : n > 10 ? "is-mid" : "";

  return (
    <>
      <div className="wl-charts-stats">
        <div className="wl-charts-stat">
          <div className="wl-charts-stat-label">Hours</div>
          <div className="wl-charts-stat-value">{fh(current.seconds)}</div>
          <ChangeLine current={current.seconds} previous={previous?.seconds ?? null} format={fh} period={period} />
        </div>
        <div className="wl-charts-stat">
          <div className="wl-charts-stat-label">Sessions</div>
          <div className="wl-charts-stat-value">{current.sessions}</div>
          <ChangeLine current={current.sessions} previous={previous?.sessions ?? null} format={String} period={period} />
        </div>
      </div>

      <section className="wl-charts-card wl-charts-bars-card" aria-label={`Hours per ${period.unit}`}>
        <div className="wl-charts-card-head">
          <h2>Hours per {period.unit}</h2>
          <div className="wl-charts-key"><span aria-hidden="true" className="wl-charts-key-line" />Average {fh(average)} a {period.unit}</div>
        </div>
        <div className={`wl-charts-plot ${density}`}>
          {real.length > 0 && <div aria-hidden="true" className="wl-charts-avg" style={{ bottom: Math.round((average / max) * plot) }} />}
          {period.bars.map((b, i) => {
            const v = values[i];
            return (
              <div key={b.start} className="wl-charts-bar" title={`${b.title}, ${v === null ? "not yet" : fh(v)}`}>
                {showValues && v !== null && v > 0 && <span className="wl-charts-bar-value">{fh(v)}</span>}
                <div className="wl-charts-bar-fill" style={{ height: v === null || v <= 0 ? 0 : Math.max(3, Math.round((v / max) * plot)) }} />
              </div>
            );
          })}
        </div>
        <div className={`wl-charts-axis ${density}`} aria-hidden="true">
          {period.bars.map((b) => <div key={b.start}>{b.label}</div>)}
        </div>
      </section>
    </>
  );
}

const RING_COLORS = 5; // --color-chart-1 … 5; later projects share --color-chart-other
const R = 100;
const CIRCLE = 2 * Math.PI * R;

function ProjectsView({ period, current, previous, nameOf }: {
  period: Period;
  current: Totals;
  previous: Totals | null;
  nameOf: (key: string) => string;
}) {
  // Projects with time now, biggest first; then ones that had time before and none now.
  const keys = [...new Set([...current.byProject.keys(), ...(previous?.byProject.keys() ?? [])])];
  const rows = keys
    .map((key) => ({ key, now: current.byProject.get(key) ?? 0, before: previous?.byProject.get(key) ?? 0 }))
    .filter((r) => r.now > 0 || r.before > 0)
    .sort((a, b) => b.now - a.now || b.before - a.before);
  const color = (i: number) => (i < RING_COLORS ? `var(--color-chart-${i + 1})` : "var(--color-chart-other)");

  // Ring: the first five projects, then everything else as one grey slice.
  const withTime = rows.filter((r) => r.now > 0);
  const slices = withTime.slice(0, RING_COLORS).map((r, i) => ({ seconds: r.now, color: color(i) }));
  const rest = withTime.slice(RING_COLORS).reduce((sum, r) => sum + r.now, 0);
  if (rest > 0) slices.push({ seconds: rest, color: "var(--color-chart-other)" });
  // Each slice's length and where it starts on the circle (px of stroke),
  // with a 3px gap between slices.
  const gap = slices.length > 1 ? 3 : 0;
  const arcs = slices.map((s, i) => {
    const before = slices.slice(0, i).reduce((sum, x) => sum + x.seconds, 0);
    return {
      color: s.color,
      length: Math.max(0, (s.seconds / current.seconds) * CIRCLE - gap),
      offset: (before / current.seconds) * CIRCLE,
    };
  });
  const share = (sec: number) => (current.seconds > 0 ? Math.round((sec / current.seconds) * 100) : 0);

  return (
    <section className="wl-charts-card wl-charts-projects" aria-label="Hours by project">
      <div className="wl-charts-ring">
        <svg viewBox="0 0 260 260" role="img" aria-label={`Hours by project: ${withTime.map((r) => `${nameOf(r.key)} ${fh(r.now)}`).join(", ") || "none"}`}>
          <circle className="wl-charts-ring-track" cx="130" cy="130" r={R} />
          {arcs.map((a, i) => (
            <circle
              key={i}
              className="wl-charts-ring-slice"
              cx="130" cy="130" r={R}
              style={{ stroke: a.color }}
              strokeDasharray={`${a.length.toFixed(2)} ${(CIRCLE - a.length).toFixed(2)}`}
              strokeDashoffset={(-a.offset).toFixed(2)}
              transform="rotate(-90 130 130)"
            />
          ))}
        </svg>
        <div className="wl-charts-ring-center">
          <div className="wl-charts-ring-total">{fh(current.seconds)}</div>
          <div className="wl-charts-ring-sub">across {current.sessions} {current.sessions === 1 ? "session" : "sessions"}</div>
        </div>
      </div>

      <div className="wl-charts-table">
        <div className="wl-charts-row is-head">
          <span>Project</span><span>Hours</span><span>Share</span><span>Change</span>
        </div>
        {rows.length === 0 && <div className="wl-charts-empty">No sessions in this period.</div>}
        {rows.map((r, i) => {
          let change = "–";
          let up = false;
          if (previous) {
            const d = Math.round((r.now - r.before) / 360) / 10; // hours, one decimal
            if (r.before < 180 && r.now >= 180) [change, up] = ["new", true];
            else if (d > 0) [change, up] = [`↑ ${fh(d * 3600)}`, true];
            else if (d < 0) change = `↓ ${fh(-d * 3600)}`;
            else change = "same";
          }
          return (
            <div key={r.key} className="wl-charts-row">
              <span className="wl-charts-name"><span className="wl-charts-dot" style={{ background: r.now > 0 ? color(i) : "var(--color-chart-other)" }} /><span className="wl-charts-name-text">{nameOf(r.key)}</span></span>
              <span className="wl-charts-hours">{fh(r.now)}</span>
              <span className="wl-charts-share">{share(r.now)}%</span>
              <span className={`wl-charts-delta${up ? " is-up" : ""}`}>{change}</span>
            </div>
          );
        })}
        <div className="wl-charts-note">
          {previous
            ? period.partial ? `Change compared with the same point in the ${PREVIOUS[period.kind]}.` : `Change compared with the ${PREVIOUS[period.kind]}.`
            : "No earlier data to compare."}
        </div>
      </div>
    </section>
  );
}
