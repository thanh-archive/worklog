import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useStore } from "../useStore";

// When the database ended the open session on its own (no ping for 3
// minutes, e.g. the laptop slept), open Finish for it once.
export function EndedAwayRedirect() {
  const { endedAway, ackEndedAway } = useStore();
  const navigate = useNavigate();
  useEffect(() => {
    if (!endedAway) return;
    ackEndedAway();
    navigate("/finish");
  }, [endedAway, ackEndedAway, navigate]);
  return null;
}
