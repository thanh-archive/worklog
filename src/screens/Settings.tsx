import { useEffect, useState } from "react";
import { AppHeader } from "../components/AppHeader";
import type { SyncResult, SyncStatus } from "../data";
import { isAdmin } from "../lib/admin";
import { formatAgo } from "../lib/stats";
import { useAuth } from "../useAuth";
import { useNow, useStore } from "../useStore";
import "./settings.css";

// Settings. For now: the admin's Sync now for the shared Explore questions.
export function Settings() {
  const { user, signOut } = useAuth();
  return (
    <div className="wl-page wl-settings-page">
      <AppHeader current={null} border />
      <main className="wl-settings">
        <h1 className="wl-h1">Settings</h1>
        <div className="wl-settings-row">
          <div className="wl-settings-value">{user?.email}</div>
          <button type="button" className="wl-btn wl-btn-secondary wl-settings-button" onClick={signOut}>Sign out</button>
        </div>
        {isAdmin(user?.email) && <ExploreSync />}
      </main>
    </div>
  );
}

function ExploreSync() {
  const { syncNow, syncStatus } = useStore();
  const now = useNow(30_000);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    syncStatus().then(setStatus).catch(() => setStatus(null));
  }, [syncStatus]);

  async function sync() {
    setSyncing(true);
    setNote(null);
    try {
      setNote(describe(await syncNow()));
      setStatus(await syncStatus());
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setSyncing(false);
    }
  }

  const last = status?.lastSync;
  return (
    <section className="wl-settings-section">
      <h2 className="wl-h2">Explore questions</h2>
      <div className="wl-settings-row">
        <div>
          <div className="wl-settings-value">Synced from your vault</div>
          <div className="wl-settings-label">
            {syncing ? "Syncing…" : last ? `Last synced ${formatAgo(Date.parse(last.finished_at), now)}${counts(last)}` : "Not synced yet"}
          </div>
        </div>
        <button type="button" className="wl-btn wl-btn-secondary wl-settings-button" onClick={sync} disabled={syncing}>
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>
      {note && <p className={`wl-settings-note${note.ok ? "" : " is-error"}`} role={note.ok ? "status" : "alert"}>{note.text}</p>}
    </section>
  );
}

// " · 2 added, 1 updated" (SPEC.md's sync line), or nothing.
function counts(run: { added: number; updated: number; archived: number }) {
  const parts = [
    run.added && `${run.added} added`,
    run.updated && `${run.updated} updated`,
    run.archived && `${run.archived} archived`,
  ].filter(Boolean);
  return parts.length ? ` · ${parts.join(", ")}` : "";
}

function describe(r: SyncResult): { ok: boolean; text: string } {
  switch (r.status) {
    case "ok":
      return { ok: true, text: `Synced${counts(r) || " · no changes"}.` };
    case "no_change":
      return { ok: true, text: "The note hasn't changed since the last sync." };
    case "too_soon":
      return { ok: false, text: "You just synced. Try again in a minute." };
    case "stopped_big_change":
    case "failed":
      return { ok: false, text: r.message };
  }
}
