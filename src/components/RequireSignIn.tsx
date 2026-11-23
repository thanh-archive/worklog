import { Outlet } from "react-router";
import { SignIn } from "../screens/SignIn";
import { useAuth } from "../useAuth";
import { useStore } from "../useStore";

// Wraps every signed-in page: shows the sign-in screen until someone is
// signed in, then the page once their data has loaded. Shows nothing for the
// moment in between, so nothing flashes (no sign-in screen for people already
// signed in, no empty Home before the data arrives).
export function RequireSignIn() {
  const { loading, user } = useAuth();
  const { ready } = useStore();
  if (loading) return null;
  if (!user) return <SignIn />;
  return ready ? <Outlet /> : null;
}
