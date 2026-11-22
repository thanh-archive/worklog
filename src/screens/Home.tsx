import { useStore } from "../useStore";
import { FirstDay } from "./FirstDay";
import { Main } from "./Main";

// "/" shows First-Day until the first session exists, then the normal Home.
export function Home() {
  const { sessions } = useStore();
  return sessions.length === 0 ? <FirstDay /> : <Main />;
}
