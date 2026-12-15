import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { OutcomeBadge } from "../components/OutcomeBadge";
import type { Outcome, Project, Session } from "../data";
import type { SessionEdit } from "../lib/sessionEdit";
import {
  addDays, formatClock, formatDayHeading, formatHM, formatLongDate, formatTimeRange, fromLocalInput,
  sessionSeconds, sessionsBetween, startOfDay, startOfWeek, toLocalInput, totalSeconds,
} from "../lib/stats";
import { useNow, useSessionName, useStore } from "../useStore";
import "./log.css";

const EXPLORE = "explore";

// Every session, newest day first. /log?session=s12 opens with that one selected.
export function Log() {
  const { sessions, projects, editSession, deleteSession, undoDelete } = useStore();
  const nameOf = useSessionName();
  const now = useNow(60_000);
  const [params] = useSearchParams();
  // "all", a project id, or "explore". Lives in this screen, so it lasts
  // while you stay on Log and resets when you leave.
  const [filter, setFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("session"));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<Session | null>(null); // shown in the Undo bar
  const selectedRow = useRef<HTMLButtonElement>(null);

  // The Undo bar stays for 6 seconds.
  useEffect(() => {
    if (!deleted) return;
    const t = setTimeout(() => setDeleted(null), 6000);
    return () => clearTimeout(t);
  }, [deleted]);

  // Coming from "Open in log": scroll the chosen session into view once.
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: "center" });
  }, []);

  // Filter menu: All projects, then projects that have sessions (latest
  // first), then Explore, each with its number of sessions.
  const latest = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const s of sessions) {
    const key = s.projectId ?? EXPLORE;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (s.projectId) latest.set(s.projectId, Math.max(latest.get(s.projectId) ?? 0, s.startedAt));
  }
  const options: FilterOption[] = [
    { id: "all", label: "All projects", count: sessions.length },
    ...projects
      .filter((p) => latest.has(p.id))
      .sort((a, b) => latest.get(b.id)! - latest.get(a.id)!)
      .map((p) => ({ id: p.id, label: p.name, count: counts.get(p.id)! })),
  ];
  if (counts.has(EXPLORE)) options.push({ id: EXPLORE, label: "Explore", count: counts.get(EXPLORE)! });

  // If the chosen project has no sessions left (all deleted), show everything.
  const active = options.some((o) => o.id === filter) ? filter : "all";
  const inFilter = (s: Session) =>
    active === "all" ? true : active === EXPLORE ? s.projectId === null : s.projectId === active;
  const shown = sessions.filter(inFilter);

  // Header line: this week's sessions in the filter
  const weekStart = startOfWeek(now);
  const thisWeek = sessionsBetween(shown, weekStart, addDays(startOfDay(now), 1));

  // Group by day: newest day first, and within a day, earliest session first.
  const days = new Map<number, Session[]>();
  for (const s of [...shown].sort((a, b) => b.startedAt - a.startedAt)) {
    const day = startOfDay(s.startedAt);
    days.set(day, [s, ...(days.get(day) ?? [])]);
  }

  // Detail panel: the selected session, or the newest one in view.
  const ordered = [...days.values()].flat();
  const detail = ordered.find((s) => s.id === selectedId) ?? ordered[0];

  function remove(s: Session) {
    const i = ordered.findIndex((x) => x.id === s.id);
    const next = ordered[i + 1] ?? ordered[i - 1];
    const gone = deleteSession(s.id);
    if (!gone) return;
    setEditingId(null);
    setSelectedId(next?.id ?? null);
    setDeleted(gone);
  }

  function undo() {
    if (!deleted) return;
    undoDelete(deleted);
    setSelectedId(deleted.id);
    setDeleted(null);
  }

  return (
    <div className="wl-page">
      <AppHeader current="log" border />
      <div className="wl-split wl-log-split">
        <div className="wl-split-main wl-log-main">
          <div className="wl-log-head">
            <div>
              <h1 className="wl-h1">Session log</h1>
              <p className="wl-log-sub">
                {thisWeek.length} {thisWeek.length === 1 ? "session" : "sessions"} this week · {formatHM(totalSeconds(thisWeek))}
              </p>
            </div>
            <ProjectFilter options={options} value={active} onChange={setFilter} />
          </div>

          <div className="wl-log-days">
            {[...days.entries()].map(([day, list]) => (
              <div key={day} className="wl-log-day">
                <div className="wl-log-day-head">
                  <span>{formatDayHeading(day, now)}</span>
                  <span className="wl-num">{formatHM(totalSeconds(list))}</span>
                </div>
                {list.map((s) => {
                  const on = s.id === detail?.id;
                  return (
                    <button
                      key={s.id}
                      ref={on ? selectedRow : undefined}
                      type="button"
                      className="wl-log-row"
                      aria-pressed={on}
                      onClick={() => setSelectedId(s.id)}
                    >
                      <span className="wl-log-time">{formatTimeRange(s.startedAt, s.endedAt)}</span>
                      <span className="wl-log-what">
                        <span className="wl-log-name">{nameOf(s)}</span>
                        {s.goal && <span className="wl-log-goal">{s.goal}</span>}
                      </span>
                      <span>{s.outcome && <OutcomeBadge outcome={s.outcome} />}</span>
                      <span className="wl-log-dur">{formatHM(sessionSeconds(s))}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="wl-side wl-log-side">
          {detail && editingId === detail.id ? (
            <EditPanel
              key={detail.id}
              session={detail}
              name={nameOf(detail)}
              projects={projects}
              onCancel={() => setEditingId(null)}
              onSave={(edit) => {
                const problem = editSession(detail.id, edit);
                if (!problem) setEditingId(null);
                return problem;
              }}
            />
          ) : detail && (
            <>
              <div>
                <div className="wl-log-detail-date">{formatLongDate(detail.startedAt)}</div>
                <div className="wl-h2 wl-log-detail-name">{nameOf(detail)}</div>
              </div>
              <div className="wl-log-detail-time">
                <div className="wl-log-detail-dur">{formatClock(sessionSeconds(detail))}</div>
                <div className="wl-log-detail-range">{formatTimeRange(detail.startedAt, detail.endedAt)}</div>
              </div>
              <div className="wl-log-detail-block">
                <div className="wl-log-detail-label-row">
                  <span className="wl-label">Goal</span>
                  <OutcomeBadge outcome={detail.outcome} />
                </div>
                <div className="wl-log-detail-goal">{detail.goal ?? "—"}</div>
              </div>
              <div className="wl-log-detail-block">
                <span className="wl-label">Output</span>
                <div className="wl-log-detail-output">{detail.output ?? "—"}</div>
              </div>
              <div className="wl-log-detail-actions">
                <button type="button" className="wl-log-edit" onClick={() => setEditingId(detail.id)}>Edit</button>
                <button type="button" className="wl-log-delete" onClick={() => remove(detail)}>Delete</button>
              </div>
            </>
          )}
        </div>
      </div>
      {deleted && (
        <div className="wl-undo-bar" role="status">
          <span>Session deleted</span>
          <button type="button" onClick={undo}>Undo</button>
        </div>
      )}
    </div>
  );
}

type FilterOption = { id: string; label: string; count: number };

// The project filter: a small grey button that opens a menu of options.
// Escape, Tab or a click outside closes it; arrow keys (and Home/End) move
// through the options; focus goes back to the button when it closes.
function ProjectFilter({ options, value, onChange }: {
  options: FilterOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = options.find((o) => o.id === value) ?? options[0];

  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  // On opening, focus the checked option.
  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  // A click outside closes it. Focus goes back to the button, unless the
  // click landed on something that takes focus itself.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (menu.current?.contains(t) || button.current?.contains(t)) return;
      setOpen(false);
      if (!t.closest?.("button, a, input, textarea, select, [tabindex]")) setTimeout(() => button.current?.focus());
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onMenuKey(e: KeyboardEvent) {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (i + 1) % list.length,
      ArrowUp: (i - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      list[next]?.focus();
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close();
    }
  }

  function onButtonKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
    }
  }

  return (
    <div className="wl-proj">
      <button
        ref={button}
        type="button"
        className="wl-proj-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={onButtonKey}
      >
        <span className="wl-proj-label">{current.label}</span>
        <svg className="wl-proj-chevron" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div ref={menu} id={menuId} role="menu" aria-label="Filter by project" className="wl-proj-menu" onKeyDown={onMenuKey}>
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="menuitemradio"
              aria-checked={o.id === current.id}
              tabIndex={-1}
              className="wl-proj-opt"
              onClick={() => {
                onChange(o.id);
                close();
              }}
            >
              <svg className="wl-proj-check" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="wl-proj-name">{o.label}</span>
              <span className="wl-proj-count">{o.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: "hit", label: "Hit" },
  { id: "partly", label: "Partly" },
  { id: "missed", label: "Missed" },
];

const EXPLORE_OPTION = "explore";

// The detail panel in edit mode. Times are shown and read in your time zone.
function EditPanel({ session, name, projects, onSave, onCancel }: {
  session: Session;
  name: string;
  projects: Project[];
  onSave: (edit: SessionEdit) => string | null;
  onCancel: () => void;
}) {
  const [goal, setGoal] = useState(session.goal ?? "");
  const [output, setOutput] = useState(session.output ?? "");
  const [outcome, setOutcome] = useState<Outcome | null>(session.outcome);
  const [project, setProject] = useState(session.projectId ?? EXPLORE_OPTION);
  const [start, setStart] = useState(toLocalInput(session.startedAt));
  const [end, setEnd] = useState(toLocalInput(session.endedAt));
  const [problem, setProblem] = useState<string | null>(null);

  // Active projects first; a finished project stays if it's this session's.
  const options = projects.filter((p) => p.finishedAt === null || p.id === session.projectId);

  function save(e: FormEvent) {
    e.preventDefault();
    const startedAt = fromLocalInput(start);
    const endedAt = fromLocalInput(end);
    if (startedAt === null || endedAt === null) {
      setProblem("Enter a start and an end time.");
      return;
    }
    setProblem(onSave({
      goal, output, outcome, startedAt, endedAt,
      projectId: project === EXPLORE_OPTION ? null : project,
    }));
  }

  return (
    <form className="wl-log-edit-form" onSubmit={save}>
      <div>
        <div className="wl-log-detail-date">Edit session</div>
        <div className="wl-h2 wl-log-detail-name">{name}</div>
      </div>

      <label className="wl-log-field">
        <span className="wl-label">Project</span>
        <select className="wl-log-input" value={project} onChange={(e) => setProject(e.target.value)}>
          {session.questionId && <option value={EXPLORE_OPTION}>Explore</option>}
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>

      <label className="wl-log-field">
        <span className="wl-label">Goal</span>
        <textarea className="wl-log-input" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </label>

      <fieldset className="wl-log-field wl-log-outcome">
        <legend className="wl-label">Outcome</legend>
        <div className="wl-log-segments">
          {OUTCOMES.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={outcome === o.id}
              onClick={() => setOutcome(outcome === o.id ? null : o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="wl-log-field">
        <span className="wl-label">Output</span>
        <textarea className="wl-log-input" rows={4} value={output} onChange={(e) => setOutput(e.target.value)} />
      </label>

      <div className="wl-log-times">
        <label className="wl-log-field">
          <span className="wl-label">Start</span>
          <input className="wl-log-input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>
        <label className="wl-log-field">
          <span className="wl-label">End</span>
          <input className="wl-log-input" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required />
        </label>
      </div>
      {(start !== toLocalInput(session.startedAt) || end !== toLocalInput(session.endedAt)) && session.pausedSeconds > 0 && (
        <div className="wl-log-note">Changing the times sets paused time to 0.</div>
      )}
      {problem && <div className="wl-log-problem" role="alert">{problem}</div>}

      <div className="wl-log-detail-actions">
        <button type="submit" className="wl-log-save">Save</button>
        <button type="button" className="wl-log-delete" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
