import { Outlet } from "react-router";
import { SignIn } from "../screens/SignIn";
import { useAuth } from "../useAuth";

// Wraps every signed-in page: shows the sign-in screen until someone is
// signed in, then the page. Shows nothing for the split second while we
// check, so the sign-in screen doesn't flash for people already signed in.
export function RequireSignIn() {
  const { loading, user } = useAuth();
  if (loading) return null;
  return user ? <Outlet /> : <SignIn />;
}
