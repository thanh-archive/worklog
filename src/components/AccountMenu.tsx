import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../useAuth";

// The round initial at the right of the header. Opens a small menu with the
// signed-in email, Settings and Sign out. Closes on a click outside or Escape.
export function AccountMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  const name: string = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? "?";

  return (
    <div className="wl-account" ref={box}>
      <button
        type="button"
        className="wl-account-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        title={user.email ?? "Account"}
        onClick={() => setOpen((o) => !o)}
      >
        {name.trim().charAt(0).toUpperCase()}
      </button>
      {open && (
        <div className="wl-account-menu" role="menu">
          <div className="wl-account-who">
            <div className="wl-account-name">{name}</div>
            {user.email && user.email !== name && <div className="wl-account-email">{user.email}</div>}
          </div>
          <Link to="/settings" role="menuitem" className="wl-account-signout" onClick={() => setOpen(false)}>
            Settings
          </Link>
          <button type="button" role="menuitem" className="wl-account-signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
