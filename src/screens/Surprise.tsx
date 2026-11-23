import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { Blobs } from "../components/Blobs";
import { DiceIcon } from "../components/DiceIcon";
import { pickQuestion } from "../lib/surprise";
import { useStore } from "../useStore";
import "./surprise.css";

// Explore → one random item from the Inbox. Shuffle for another.
export function Surprise() {
  const { questions, markQuestionShown } = useStore();
  // Pick one when the page opens.
  const [pickedId, setPickedId] = useState(() => pickQuestion(questions, Date.now())?.id ?? null);
  const shuffle = () => setPickedId(pickQuestion(questions, Date.now())?.id ?? null);

  // Showing an item adds 1 to its "times shown" (once per pick).
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (pickedId && counted.current !== pickedId) {
      counted.current = pickedId;
      markQuestionShown(pickedId);
    }
  }, [pickedId, markQuestionShown]);

  const live = questions.filter((q) => q.archivedAt === null);
  if (live.length === 0) return <EmptyInbox />;
  const question = questions.find((q) => q.id === pickedId);

  return (
    <div className="wl-page is-display">
      <Blobs />
      <div className="wl-page-content">
        <AppHeader current="track" glass />
        <div className="wl-surprise">
          <div className="wl-surprise-kicker">Surprise pick · from {live.length} items in Inbox</div>
          <div className="wl-surprise-card">
            {question && (
              <>
                <div><span className="wl-surprise-topic">{question.topic}</span></div>
                <div className="wl-surprise-title">{question.text}</div>
              </>
            )}
          </div>
          <div className="wl-surprise-actions">
            <button type="button" className="wl-shuffle" onClick={shuffle}>
              <DiceIcon size={16} />
              Shuffle
            </button>
            {question && (
              <Link to={`/track?question=${question.id}`} className="wl-btn wl-btn-primary wl-start-on-this">
                Start session on this
              </Link>
            )}
          </div>
          <Link to="/" className="wl-back-home">Back to home</Link>
        </div>
      </div>
    </div>
  );
}

// No live questions yet (the Obsidian sync comes later).
function EmptyInbox() {
  return (
    <div className="wl-page is-display">
      <Blobs />
      <div className="wl-page-content">
        <AppHeader current="track" glass />
        <div className="wl-surprise">
          <div className="wl-surprise-card">
            <div className="wl-surprise-title">Your Inbox is empty</div>
            <p className="wl-surprise-empty">
              Surprise me picks articles and topics from your vault’s Inbox. Connect your Obsidian vault in
              Settings, and its questions show up here after the next sync.
            </p>
          </div>
          <div className="wl-surprise-actions">
            <Link to="/settings" className="wl-btn wl-btn-primary wl-start-on-this">Open Settings</Link>
          </div>
          <Link to="/" className="wl-back-home">Back to home</Link>
        </div>
      </div>
    </div>
  );
}
