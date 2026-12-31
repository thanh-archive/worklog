import { type ReactNode, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { analyzePeriod, type PeriodAnalysis } from "../data";
import { type ProgressEvent, type StepView, checklist } from "../lib/analysisProgress";
import {
  EXPLORE_KEY, PERIOD_KINDS, averageOf, barSeconds, comparisonWindow, getPeriod, maxOffset, percentChange, totalsBetween,
  type Period, type PeriodKind, type Totals,
} from "../lib/periods";
import { formatHours } from "../lib/stats";
import { useNow, useStore } from "../useStore";
import "./charts.css";

// Charts (design/charts/Charts-Time.html, Charts-Projects.html).
// /charts?view=projects&period=M&back=2: the tab, the period kind and how
// many periods back. Switching tabs keeps the period.
export function Charts() {
  const { sessions, projects, account, mode, guest } = useStore();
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

  // One analysis per period, the same on both tabs. Changing the period
  // shows the button again (the saved state no longer matches its key).
  const periodKey = `${kind}:${period.start}`;
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const shown = analysis?.key === periodKey ? analysis : null;
  const analyze = () => {
    const key = periodKey;
    setAnalysis({ key, phase: "busy", events: [] });
    // Each progress event from the server moves the checklist on.
    const onProgress = (e: ProgressEvent) => setAnalysis((a) => (a?.key === key && a.phase === "busy" ? { ...a, events: [...a.events, e] } : a));
    const request = mode === "real" ? analyzePeriod(kind, period.start, onProgress) : demoAnalysis(period, current.sessions, onProgress);
    request.then(
      (result) => setAnalysis((a) => (a?.key === key ? { key, phase: "done", result } : a)),
      (e: Error) => setAnalysis((a) => (a?.key === key ? { key, phase: "error", message: e.message } : a)),
    );
  };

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
            {/* Arrows first, so they never move when the title's width changes. */}
            <div className="wl-charts-steps">
              <button type="button" aria-label="Earlier" disabled={back >= oldest} onClick={() => step(back + 1)}>
                <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M9 2.5L4.5 7 9 11.5" /></svg>
              </button>
              <button type="button" aria-label="Later" disabled={back <= 0} onClick={() => step(back - 1)}>
                <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M5 2.5L9.5 7 5 11.5" /></svg>
              </button>
            </div>
            <h1>{period.label}</h1>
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

          {shown ? (
            <AnalysisPanel state={shown} period={period} onHide={() => setAnalysis(null)} onRetry={analyze} />
          ) : !guest && ( // Analyze needs an account
            <button type="button" className="wl-charts-analyze" onClick={analyze} aria-controls="wl-analysis" aria-expanded="false">
              <Sparkle />{ANALYZE[kind]}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

// 15.1h · 486h (one decimal below 100, like the designs), minutes under an hour: 12m
function fh(seconds: number): string {
  if (seconds > 0 && seconds < 3600) return formatHours(seconds);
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
  const max = Math.max(...real, 3600); // at least 1 hour tall, so 12 minutes doesn't fill the chart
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
            const d = r.now - r.before;
            // Too small to show: a minute, or 0.05h once hours are shown.
            const same = Math.abs(d) < (Math.max(r.now, r.before) < 3600 ? 60 : 180);
            if (r.before < 60 && r.now >= 60) [change, up] = ["new", true];
            else if (same) change = "same";
            else if (d > 0) [change, up] = [`↑ ${fh(d)}`, true];
            else change = `↓ ${fh(-d)}`;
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

// ---------------------------------------------------------------- analysis
// design/charts/Charts-Time.html (click flow), Charts-Time-Analysis.html (open)

type Analysis =
  | { key: string; phase: "busy"; events: ProgressEvent[] } // none yet: maybe a saved review
  | { key: string; phase: "done"; result: PeriodAnalysis }
  | { key: string; phase: "error"; message: string };

const ANALYZE: Record<PeriodKind, string> = { W: "Analyze this week", M: "Analyze this month", "6M": "Analyze these 6 months", Y: "Analyze this year" };
const YOUR: Record<PeriodKind, string> = { W: "Your week", M: "Your month", "6M": "Your 6 months", Y: "Your year" };
const THIS: Record<PeriodKind, string> = { W: "this week", M: "this month", "6M": "these 6 months", Y: "this year" };
const STAGGER = (i: number) => i * 90; // ms, like the design

// "Written by Claude from 12 sessions this week and 112 over the last 8 weeks, plus your calendar."
function footer(kind: PeriodKind, r: PeriodAnalysis): string {
  const n = (x: number) => `${x} ${x === 1 ? "session" : "sessions"}`;
  return `Written by Claude from ${n(r.sessions)} ${THIS[kind]} and ${r.latelySessions} over the last 8 weeks${r.calendar ? ", plus your calendar" : ""}.`;
}

function Sparkle() {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6z" fill="currentColor" />
      <path d="M15.5 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" />
    </svg>
  );
}

// Grey ring (waiting), spinner (running), green check (done).
function StepIcon({ state }: { state: StepView["state"] }) {
  if (state === "done") {
    return (
      <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="9" className="wl-analysis-check-fill" />
        <path d="M6 10.2l2.7 2.7L14.2 7.4" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="wl-analysis-check-mark" />
      </svg>
    );
  }
  if (state === "running") {
    return (
      <svg className="wl-analysis-spin" width="14" height="14" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" fill="none" strokeWidth="2" className="wl-analysis-spin-track" />
        <path d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5" fill="none" strokeWidth="2" strokeLinecap="round" className="wl-analysis-spin-arc" />
      </svg>
    );
  }
  return <span className="wl-analysis-ring" aria-hidden="true" />;
}

function AnalysisPanel({ state, period, onHide, onRetry }: {
  state: Analysis;
  period: Period;
  onHide: () => void;
  onRetry: () => void;
}) {
  const busy = state.phase === "busy";
  let status: string;
  if (state.phase === "busy") status = `Analyzing ${period.label}`;
  else if (state.phase === "done") status = `${YOUR[period.kind]}, ${state.result.label}`;
  else status = /^Couldn.t write the analysis/.test(state.message) || /analyses in the last day/.test(state.message) ? state.message : `Couldn’t write the analysis. ${state.message}`;

  // The done state's parts, top to bottom (empty ones left out), each
  // fading up 90 ms after the one before, like the design.
  const parts: { key: string; node: ReactNode }[] = [];
  if (state.phase === "done") {
    const r = state.result;
    parts.push({ key: "head", node: <p className="wl-analysis-headline">{r.headline}</p> });
    if (r.summary) parts.push({ key: "summary", node: <div className="wl-analysis-text">{r.summary}</div> });
    if (r.made) parts.push({ key: "made", node: <><div className="wl-analysis-label">What you made</div><div className="wl-analysis-text">{r.made}</div></> });
    r.patterns.forEach((p, i) => parts.push({
      key: `pattern${i}`,
      node: <>
        {i === 0 && <div className="wl-analysis-label">Patterns</div>}
        <div className="wl-analysis-title">{p.title}</div>
        <div className="wl-analysis-text is-secondary">{p.body}</div>
      </>,
    }));
    parts.push({ key: "try", node: <><div className="wl-analysis-try-label">One thing to try</div><div className="wl-analysis-text">{r.try}</div></> });
  }
  return (
    <section id="wl-analysis" className="wl-analysis" aria-label="Analysis" aria-busy={busy}>
      <div className="wl-analysis-head">
        <div className={`wl-analysis-status${busy ? " is-title" : ""}`}>
          {state.phase === "done" && <span className="wl-analysis-icon"><Sparkle /></span>}
          <span role="status">{status}</span>
        </div>
        {state.phase === "done" && (
          <button type="button" className="wl-analysis-hide" onClick={onHide} aria-controls="wl-analysis" aria-expanded="true">Hide</button>
        )}
        {state.phase === "error" && <button type="button" className="wl-analysis-retry" onClick={onRetry}>Try again</button>}
      </div>

      {/* Shown from the first progress event: a saved review comes with none,
          so it appears without the checklist. */}
      {state.phase === "busy" && state.events.length > 0 && (
        <ol className="wl-analysis-steps">
          {checklist(state.events).map((step) => (
            <li key={step.name} className={`wl-analysis-step is-${step.state}`}>
              <span className="wl-analysis-step-icon"><StepIcon state={step.state} /></span>
              <span className="wl-analysis-step-name">{step.name}</span>
              <span className="wl-analysis-step-detail">{step.detail}</span>
            </li>
          ))}
        </ol>
      )}

      {state.phase === "done" && (
        <div className="wl-analysis-body">
          {parts.map((p, i) => (
            <div key={p.key} className={`wl-analysis-up wl-analysis-part${p.key === "try" ? " is-try" : ""}`} style={{ animationDelay: `${STAGGER(i)}ms` }}>
              {p.node}
            </div>
          ))}
          <div className="wl-analysis-up wl-analysis-foot" style={{ animationDelay: `${STAGGER(parts.length)}ms` }}>
            {footer(period.kind, state.result)}
          </div>
        </div>
      )}
    </section>
  );
}

// Demo mode (dev only): no account to analyze, so a fixed sample after a
// moment, to show the flow.
function demoAnalysis(period: Period, sessions: number, onProgress: (e: ProgressEvent) => void): Promise<PeriodAnalysis> {
  // Demo only: there's no server, so the sample's events are played back.
  const events: ProgressEvent[] = [
    { step: "sessions", status: "done", detail: `${sessions} this week, 112 in 8 weeks` },
    { step: "calendar", status: "done", detail: "46 events, 31 free hours" },
    { step: "patterns", status: "done", detail: "" },
    ...[1, 2, 3, 4, 5, 6, 7].map((parts): ProgressEvent => ({ step: "writing", status: "progress", parts })),
  ];
  events.forEach((e, i) => setTimeout(() => onProgress(e), 300 + i * 350));
  return new Promise((resolve) => setTimeout(() => resolve({
    headline: "About the same hours as last week, but cut into smaller pieces, and the small pieces rarely got finished.",
    summary: "Tuesday to Thursday was a strong run, with more than 11 hours across three days. Then you stopped. Friday stayed empty, even though your calendar was clear.",
    made: "Most of your time went to Thesis Chapter 3: you drafted the 3.2 intro and half of 3.3. The Rust runtime passed its first tests. Japanese prep was review only, with no new chapter done.",
    patterns: [
      { title: "Mornings are when you finish things.", body: "Over the last two months, most of your morning sessions ended with the goal done. Sessions that start right after class finish about half as often." },
      { title: "A big day buys you a quiet one.", body: "After a day of three hours or more, you usually do much less the next day. This week, the long Thursday came right before an empty Friday." },
      { title: "Free time on your calendar goes unused.", body: "You had about 30 free hours this week and worked in less than a third of them. Most sessions were squeezed in around class instead." },
    ],
    try: "Next week, Thursday from 9 to 11:30 is free. Use it for one long Thesis drafting session, and keep the short gaps between classes for Japanese review.",
    label: period.label,
    sessions,
    latelySessions: 112,
    calendar: true,
  }), 300 + 10 * 350));
}
