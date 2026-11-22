import type { KeyboardEvent } from "react";

// The longer the goal, the smaller the text (rule from design/Track-Goal.html).
// Each size matches a --goal-size-N token.
const SIZES = [
  { maxChars: 24, px: 64, token: "--goal-size-1" },
  { maxChars: 48, px: 52, token: "--goal-size-2" },
  { maxChars: 80, px: 42, token: "--goal-size-3" },
  { maxChars: 130, px: 34, token: "--goal-size-4" },
  { maxChars: Infinity, px: 28, token: "--goal-size-5" },
];
const BOX_WIDTH = 960;

function goalFontSize(length: number) {
  return SIZES.find((s) => length <= s.maxChars)!;
}

// Grow the box to fit about how many lines the text needs (1 to 5).
function goalBoxHeight(length: number, px: number): number {
  const charsPerLine = Math.floor(BOX_WIDTH / (px * 0.5));
  const lines = Math.min(5, Math.max(1, Math.ceil(length / charsPerLine)));
  return Math.round(lines * px * 1.12 + 14);
}

type Props = {
  projectName: string;
  goal: string;
  onGoalChange: (goal: string) => void;
  onStart: () => void;
};

export function GoalStep({ projectName, goal, onGoalChange, onStart }: Props) {
  const size = goalFontSize(goal.length);

  // Enter starts tracking; Shift+Enter adds a new line.
  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onStart();
    }
  }

  return (
    <div className="wl-goal-step">
      <div className="wl-project-name">{projectName}</div>
      <label htmlFor="wl-goal" className="wl-muted wl-goal-label">
        Goal for this session
      </label>
      <textarea
        id="wl-goal"
        rows={1}
        className="wl-goal-input"
        value={goal}
        onChange={(e) => onGoalChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="What will you finish?"
        autoFocus
        style={{
          fontSize: `var(${size.token})`,
          height: goalBoxHeight(goal.length, size.px),
        }}
      />
      <div className="wl-goal-actions">
        <button type="button" className="wl-btn wl-btn-primary wl-start-button" onClick={onStart}>
          Start tracking
        </button>
        <div className="wl-muted">Shift+Enter for a new line</div>
      </div>
    </div>
  );
}
