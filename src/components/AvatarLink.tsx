import { Link } from "react-router";
import { useAuth } from "../useAuth";

// The round initial at the top right (design/Home.html, Settings.html):
// opens Settings. Dark while you're on Settings.
export function AvatarLink({ current = false }: { current?: boolean }) {
  const { user } = useAuth();
  if (!user) return null;
  const name: string = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? "?";
  return (
    <Link
      to="/settings"
      className={`wl-avatar${current ? " is-current" : ""}`}
      aria-label="Settings"
      title="Settings"
      aria-current={current ? "page" : undefined}
    >
      {name.trim().charAt(0).toUpperCase()}
    </Link>
  );
}
