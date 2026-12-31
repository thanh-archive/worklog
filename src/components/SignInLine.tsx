import { Link, useLocation } from "react-router";

// For people using Worklog without an account. Only "Sign in" is a link.
export function SignInLine() {
  const { pathname } = useLocation();
  return (
    <span className="wl-signin-ask">
      <Link to="/signin" state={{ from: pathname }}>Sign in</Link> to save your progress
    </span>
  );
}
