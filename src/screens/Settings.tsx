import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { AppHeader } from "../components/AppHeader";
import type { SyncResult } from "../data";
import { formatAgo } from "../lib/stats";
import { useNow, useStore } from "../useStore";
import "./settings.css";

const APP_SLUG = import.meta.env.VITE_GITHUB_APP_SLUG;
const STATE_KEY = "worklog-github-state";

// Settings: connect the Obsidian vault (through GitHub) for Explore.
export function Settings() {
  const { account, saveGithubSettings, connectGithub, syncNow, lastSync, syncProblem, mode } = useStore();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();

  // GitHub's reply after installing the app, read once when the page opens.
  const [reply] = useState(() => readGithubReply(params));

  const [repo, setRepo] = useState(account?.githubRepo ?? "");
  const [path, setPath] = useState(account?.questionsPath ?? "Questions.md");
  const [repos, setRepos] = useState<string[]>([]);
  const [connectNote, setConnectNote] = useState<{ ok: boolean; text: string } | null>(reply?.note ?? null);
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncNote, setSyncNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"connect" | "save" | "sync" | null>(reply?.connect ? "connect" : null);

  // Finish connecting: tidy the address bar (the code works once), then have
  // the server check the installation is yours and save it.
  const started = useRef(false);
  useEffect(() => {
    if (!reply || started.current) return;
    started.current = true;
    sessionStorage.removeItem(STATE_KEY);
    setParams({}, { replace: true });
    if (!reply.connect) return;
    connectGithub(reply.connect.installationId, reply.connect.code)
      .then((r) => {
        setRepos(r.repos);
        if (r.repos.length === 1) setRepo((current) => current || r.repos[0]);
        setConnectNote({ ok: true, text: `Connected to GitHub as ${r.account}.` });
      })
      .catch((e: Error) => setConnectNote({ ok: false, text: e.message }))
      .finally(() => setBusy(null));
  }, [reply, setParams, connectGithub]);

  function startConnect() {
    const state = crypto.randomUUID();
    sessionStorage.setItem(STATE_KEY, state);
    window.location.assign(`https://github.com/apps/${APP_SLUG}/installations/new?state=${state}`);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const cleanRepo = repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    const cleanPath = path.trim().replace(/^\/+/, "");
    if (cleanRepo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleanRepo)) {
      setSaveNote({ ok: false, text: "Write the repository as owner/name, for example thanh-archive/vault." });
      return;
    }
    if (!cleanPath || cleanPath.includes("..")) {
      setSaveNote({ ok: false, text: "Write the file's path inside the repository, for example Questions.md or Inbox/Questions.md." });
      return;
    }
    setBusy("save");
    try {
      await saveGithubSettings(cleanRepo || null, cleanPath);
      setRepo(cleanRepo);
      setPath(cleanPath);
      setSaveNote({ ok: true, text: "Saved." });
    } catch (err) {
      setSaveNote({ ok: false, text: `Couldn't save: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  }

  async function sync() {
    setBusy("sync");
    setSyncNote(null);
    try {
      setSyncNote(describe(await syncNow()));
    } catch (err) {
      setSyncNote({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const connected = account?.githubConnected ?? false;
  const canSync = connected && !!account?.githubRepo;

  return (
    <div className="wl-page wl-settings-page">
      <AppHeader current={null} border />
      <main className="wl-settings">
        <h1 className="wl-h1">Settings</h1>

        <section className="wl-settings-section" aria-labelledby="wl-vault-heading">
          <div>
            <h2 className="wl-h2" id="wl-vault-heading">Obsidian vault</h2>
            <p className="wl-settings-hint">
              Surprise me picks articles and topics from your vault’s Inbox. Worklog reads only the one file you choose,
              through GitHub, and never changes it.
            </p>
          </div>

          <div className="wl-settings-row">
            <div>
              <div className="wl-settings-label">GitHub</div>
              <div className="wl-settings-value">
                <span className={`wl-settings-dot${connected ? " is-on" : ""}`} />
                {connected ? "Connected" : "Not connected"}
              </div>
            </div>
            <button
              type="button"
              className="wl-btn wl-btn-secondary wl-settings-button"
              onClick={startConnect}
              disabled={!APP_SLUG || busy !== null || mode !== "real"}
              title={!APP_SLUG ? "Set VITE_GITHUB_APP_SLUG first" : undefined}
            >
              {busy === "connect" ? "Connecting…" : connected ? "Reconnect GitHub" : "Connect GitHub"}
            </button>
          </div>
          {connectNote && <Note {...connectNote} />}

          <form className="wl-settings-form" onSubmit={save}>
            <label className="wl-settings-field">
              <span className="wl-settings-label">Repository</span>
              <input
                className="wl-input"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="owner/vault"
                list="wl-repos"
                autoComplete="off"
                spellCheck={false}
              />
              <datalist id="wl-repos">{repos.map((r) => <option key={r} value={r} />)}</datalist>
            </label>
            <label className="wl-settings-field">
              <span className="wl-settings-label">File path</span>
              <input
                className="wl-input"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="Questions.md"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <div className="wl-settings-actions">
              <button type="submit" className="wl-btn wl-btn-primary wl-settings-button" disabled={busy !== null}>
                {busy === "save" ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
          {saveNote && <Note {...saveNote} />}

          <div className="wl-settings-row">
            <div>
              <div className="wl-settings-label">Last sync</div>
              <div className="wl-settings-value">
                {lastSync ? <>{formatAgo(lastSync.finishedAt, now)}{counts(lastSync)}</> : "Not synced yet"}
              </div>
              {syncProblem && (
                <div className="wl-settings-problem">
                  {formatAgo(syncProblem.finishedAt, now)}:{" "}
                  {syncProblem.status === "stopped_big_change" ? "stopped, too many questions would be archived." : "the sync failed."}
                  {syncProblem.error && <> {syncProblem.error}</>}
                </div>
              )}
            </div>
            <button
              type="button"
              className="wl-btn wl-btn-secondary wl-settings-button"
              onClick={sync}
              disabled={!canSync || busy !== null}
              title={!canSync ? "Connect GitHub and save a repository first" : undefined}
            >
              {busy === "sync" ? "Syncing…" : "Sync now"}
            </button>
          </div>
          {syncNote && <Note {...syncNote} />}
          <p className="wl-settings-hint">Worklog also syncs on its own every 2 days.</p>
        </section>
      </main>
    </div>
  );
}

// What GitHub's reply in the address bar means: nothing (no reply), a
// message to show, or an installation to connect. The `state` must match the
// one saved when Connect GitHub was pressed in this browser, so a link from
// somewhere else can't connect someone else's GitHub to this account.
function readGithubReply(params: URLSearchParams):
  | { note: { ok: boolean; text: string } | null; connect: { installationId: string; code: string } | null }
  | null {
  const installationId = params.get("installation_id");
  const setupAction = params.get("setup_action");
  if (!installationId && !setupAction) return null;
  const code = params.get("code");
  if (setupAction === "request") {
    return { note: { ok: true, text: "GitHub asked the account owner to approve the install. Connect again once it's approved." }, connect: null };
  }
  if (!installationId || !code) {
    return { note: { ok: false, text: "GitHub didn't send a sign-in code back. In the GitHub App's settings, turn on “Request user authorization (OAuth) during installation”, then try again." }, connect: null };
  }
  const expected = sessionStorage.getItem(STATE_KEY);
  if (!expected || params.get("state") !== expected) {
    return { note: { ok: false, text: "That GitHub link didn't start here, so it wasn't used. Press Connect GitHub to try again." }, connect: null };
  }
  return { note: null, connect: { installationId, code } };
}

function Note({ ok, text }: { ok: boolean; text: string }) {
  return <p className={`wl-settings-note${ok ? "" : " is-error"}`} role={ok ? "status" : "alert"}>{text}</p>;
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
      return { ok: true, text: "Your note hasn't changed since the last sync." };
    case "not_connected":
      return { ok: false, text: "Connect GitHub and save a repository first." };
    case "too_soon":
      return { ok: false, text: "You just synced. Try again in a minute." };
    case "stopped_big_change":
    case "failed":
      return { ok: false, text: r.message };
  }
}
