import { useRef, useState, type KeyboardEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { AppHeader, PaletteButton } from "../components/AppHeader";
import { Blobs } from "../components/Blobs";
import { typeScale, useElementWidth, useWindowWidth } from "../lib/viewport";
import { useStore } from "../useStore";
import "./track.css";

// The longer the goal, the smaller the text (rule from design/Track-Goal.html).
// Each size matches a --goal-size-N token.
const SIZES = [
  { maxChars: 24, px: 64, token: "--goal-size-1" },
  { maxChars: 48, px: 52, token: "--goal-size-2" },
  { maxChars: 80, px: 42, token: "--goal-size-3" },
  { maxChars: 130, px: 34, token: "--goal-size-4" },
  { maxChars: Infinity, px: 28, token: "--goal-size-5" },
];
const BOX_WIDTH = 960; // widest the box gets (also in track.css)

// Grow the box to fit about how many lines the text needs (1 to 5).
// `px` is the font size as shown (the token's size × the window's type scale).
function goalBoxHeight(length: number, px: number, boxWidth: number): number {
  const charsPerLine = Math.max(1, Math.floor(boxWidth / (px * 0.5)));
  const lines = Math.min(5, Math.max(1, Math.ceil(length / charsPerLine)));
  return Math.round(lines * px * 1.12 + 14);
}

// /track?project=p1   → a project session
// /track?question=q2  → an Explore session, goal filled with the question
// /track              → the first active project
export function TrackGoal() {
  const { running, activeProjects, questions, startSession } = useStore();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const question = questions.find((q) => q.id === params.get("question"));
  const project = question ? null : activeProjects.find((p) => p.id === params.get("project")) ?? activeProjects[0];
  const [goal, setGoal] = useState(question?.text ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const boxWidth = useElementWidth(box) || BOX_WIDTH;
  const scale = typeScale(useWindowWidth());

  if (running) return <Navigate to="/track/running" replace />;
  if (!question && !project) return <Navigate to="/" replace />;

  const name = project?.name ?? "Explore";
  const size = SIZES.find((s) => goal.length <= s.maxChars)!;

  function start() {
    startSession({ projectId: project?.id ?? null, questionId: question?.id ?? null, goal });
    navigate("/track/running");
  }

  // Enter starts tracking; Shift+Enter adds a new line.
  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      start();
    }
  }

  return (
    <div className="wl-page is-display">
      <Blobs />
      <div className="wl-page-content">
        <AppHeader current="track" glass right={<PaletteButton />} />
        <div className="wl-goal-step">
          <div className="wl-project-name">{name}</div>
          <label htmlFor="wl-goal" className="wl-muted wl-goal-label">
            Goal for this session
          </label>
          <textarea
            id="wl-goal"
            ref={box}
            rows={1}
            className="wl-goal-input"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="What will you finish?"
            autoFocus
            style={{ fontSize: `var(${size.token})`, height: goalBoxHeight(goal.length, size.px * scale, boxWidth) }}
          />
          <div className="wl-goal-actions">
            <button type="button" className="wl-btn wl-btn-primary wl-start-button" onClick={start}>
              Start tracking
            </button>
            <div className="wl-muted">Shift+Enter for a new line</div>
          </div>
        </div>
      </div>
    </div>
  );
}
