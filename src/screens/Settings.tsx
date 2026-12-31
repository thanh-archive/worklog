import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router";
import { AppHeader } from "../components/AppHeader";
import { ContactDeveloper } from "../components/ContactDeveloper";
import {
  calendarFeedUrl, connectCalendar, connectedCalendars, googleSubscribeUrl, markCalendarInGoogle, myCalendarFeed,
  removeCalendar, replaceCalendarToken,
  type CalendarFeed, type ConnectedCalendar, type SyncResult, type SyncStatus,
} from "../data";
import { isAdmin } from "../lib/admin";
import { formatAgo } from "../lib/stats";
import { useAuth } from "../useAuth";
import { useNow, useStore } from "../useStore";
import "./settings.css";

// Settings (design/Settings.html): account, time zone, calendar feed, the
// admin's Explore sync, and Contact developer (design/Contact-Developer.html).
export function Settings() {
  const { user } = useAuth();
  const { guest } = useStore();
  if (guest) return <Navigate to="/" replace />; // everything here belongs to an account
  return (
    <div className="wl-page wl-settings-page">
      <AppHeader current={null} border />
      <div className="wl-settings-scroll">
        <main className="wl-settings">
          <h1 className="wl-settings-title">Settings</h1>
          <AccountSection />
          <CalendarSection />
          {isAdmin(user?.email) && <ExploreSection />}
          <div className="wl-settings-footer">
            <ContactDeveloper />
            <Link to="/privacy">Privacy</Link>
          </div>
        </main>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- account

function AccountSection() {
  const { user, signOut } = useAuth();
  const { account, saveTimeZone } = useStore();
  const [error, setError] = useState<string | null>(null);
  const name: string = user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? user?.email ?? "";
  const zone = account?.timeZone ?? "UTC";

  // Every time zone the browser knows, with yours first if it's missing.
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf("timeZone");
    return all.includes(zone) ? all : [zone, ...all];
  }, [zone]);

  async function changeZone(next: string) {
    setError(null);
    try {
      await saveTimeZone(next);
    } catch (e) {
      setError(`Couldn’t save: ${(e as Error).message}`);
    }
  }

  return (
    <section aria-labelledby="wl-s-acc" className="wl-settings-section">
      <h2 id="wl-s-acc" className="wl-settings-heading">Account</h2>
      <div className="wl-settings-card wl-settings-account">
        <div aria-hidden="true" className="wl-settings-initial">{name.trim().charAt(0).toUpperCase()}</div>
        <div className="wl-settings-who">
          <div className="wl-settings-name">{name}</div>
          {user?.email && user.email !== name && <div className="wl-settings-sub">{user.email}</div>}
        </div>
        <button type="button" className="wl-settings-btn2" onClick={signOut}>Sign out</button>
      </div>
      <div className="wl-settings-card wl-settings-row">
        <div>
          <label htmlFor="wl-tz" className="wl-settings-name">Time zone</label>
          <div className="wl-settings-sub">Decides which day a session counts toward.</div>
          {error && <div className="wl-settings-error" role="alert">{error}</div>}
        </div>
        <select id="wl-tz" className="wl-settings-select" value={zone} onChange={(e) => changeZone(e.target.value)}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- calendar

function CalendarSection() {
  const { mode } = useStore();
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);

  // Your feed, if you've made one already. Nothing is created here.
  useEffect(() => {
    myCalendarFeed(false).then(setFeed).catch(() => setFeed(null));
  }, []);

  const url = feed ? calendarFeedUrl(feed.token) : "";

  async function addToGoogle() {
    setError(null);
    // Open the tab right away (a tab opened after waiting gets blocked).
    const tab = window.open("about:blank", "_blank");
    setBusy(true);
    try {
      const current = feed ?? (await myCalendarFeed(true));
      if (!current) throw new Error("No calendar link.");
      const marked = await markCalendarInGoogle();
      setFeed(marked);
      const google = googleSubscribeUrl(calendarFeedUrl(marked.token));
      if (tab) {
        tab.opener = null;
        tab.location.href = google;
      } else {
        window.location.href = google;
      }
    } catch (e) {
      tab?.close();
      setError(`Couldn’t set up the calendar: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function stopShowing() {
    setError(null);
    setBusy(true);
    try {
      setFeed(await replaceCalendarToken());
    } catch (e) {
      setError(`Couldn’t stop it: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleOther() {
    const next = !otherOpen;
    setOtherOpen(next);
    if (next && !feed) {
      try {
        setFeed(await myCalendarFeed(true));
      } catch (e) {
        setError(`Couldn’t make the link: ${(e as Error).message}`);
      }
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      linkInput.current?.select(); // the browser said no: select it for ⌘C
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const showing = feed?.google ?? false;
  const demo = mode !== "real";

  return (
    <section aria-labelledby="wl-s-cal" className="wl-settings-section">
      <h2 id="wl-s-cal" className="wl-settings-heading">Calendar</h2>
      <div className="wl-settings-card wl-settings-calendar">
        {!showing ? (
          <div className="wl-settings-row">
            <div>
              <div className="wl-settings-name">Show your sessions in Google Calendar</div>
              <div className="wl-settings-sub">Each finished session appears as an event, titled with your goal.</div>
            </div>
            <button type="button" className="wl-settings-btn1" onClick={addToGoogle} disabled={busy || demo}>
              Add to Google Calendar
            </button>
          </div>
        ) : (
          <div className="wl-in wl-settings-row">
            <div>
              <div className="wl-settings-name wl-settings-on"><span aria-hidden="true" className="wl-settings-on-dot" />Showing in Google Calendar</div>
              <div className="wl-settings-sub">New sessions appear within a few hours. Google decides the timing.</div>
            </div>
            <button type="button" className="wl-settings-btn2" onClick={stopShowing} disabled={busy}>Stop showing</button>
          </div>
        )}
        {error && <div className="wl-settings-error" role="alert">{error}</div>}
        <div className="wl-settings-divider" />
        <button
          type="button"
          className="wl-settings-linkbtn"
          onClick={toggleOther}
          aria-expanded={otherOpen}
          aria-controls="wl-other"
          disabled={demo}
        >
          Use Apple Calendar or Outlook?
        </button>
        {otherOpen && (
          <div id="wl-other" className="wl-in wl-settings-other">
            <div className="wl-settings-sub">Copy this link, then add it in your calendar app as a subscribed calendar.</div>
            <div className="wl-settings-copy">
              <label htmlFor="wl-link" className="wl-visually-hidden">Calendar link</label>
              <input id="wl-link" ref={linkInput} type="text" readOnly value={url} className="wl-settings-link" onFocus={(e) => e.target.select()} />
              <button type="button" className="wl-settings-copybtn" onClick={copy} disabled={!url}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </div>
        )}
      </div>
      <AnalysisCalendars demo={demo} />
    </section>
  );
}

// ---------------------------------------------------------------- calendars for analysis

const MAX_CALENDARS = 5;

// "Use my calendar in analysis": up to 5 secret iCal links. Once saved, a
// link is never shown again (the server doesn't send it back).
function AnalysisCalendars({ demo }: { demo: boolean }) {
  const [calendars, setCalendars] = useState<ConnectedCalendar[] | null>(null); // null = loading
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (demo) return; // demo mode has no account to read
    let current = true;
    connectedCalendars()
      .then((list) => current && setCalendars(list))
      .catch((e: Error) => {
        if (!current) return;
        setCalendars([]);
        setError(`Couldn’t load your calendars: ${e.message}`);
      });
    return () => {
      current = false;
    };
  }, [demo]);

  async function connect(e: FormEvent) {
    e.preventDefault();
    if (!link.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await connectCalendar(link);
      setCalendars((list) => [...(list ?? []), saved]);
      setLink(""); // the link isn't kept anywhere in the app
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError(null);
    try {
      await removeCalendar(id);
      setCalendars((list) => (list ?? []).filter((c) => c.id !== id));
    } catch (err) {
      setError(`Couldn’t remove it: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const loaded = demo ? [] : calendars; // null = still loading
  const list = loaded ?? [];
  return (
    <div className="wl-settings-card wl-settings-calendar">
      <div>
        <div className="wl-settings-name">Use my calendar in analysis</div>
        <div className="wl-settings-sub">
          Paste your calendar’s secret iCal link. Worklog reads event times to find when you work best. When you click
          Analyze, titles of events next to your sessions are sent to Claude.
        </div>
      </div>

      <button
        type="button"
        className="wl-settings-linkbtn"
        onClick={() => setHelpOpen((o) => !o)}
        aria-expanded={helpOpen}
        aria-controls="wl-ical-help"
      >
        Where do I find it?
      </button>
      {helpOpen && (
        <div id="wl-ical-help" className="wl-in wl-settings-help">
          <ol className="wl-settings-steps">
            <li>Open Google Calendar and go to Settings.</li>
            <li>Under “Settings for my calendars”, pick your calendar.</li>
            <li>Open “Integrate calendar”.</li>
            <li>Copy “Secret address in iCal format”.</li>
          </ol>
          <div className="wl-settings-sub">Outlook and Apple Calendar have a similar publish link.</div>
        </div>
      )}

      {loaded === null && <div className="wl-settings-sub">Checking your calendars…</div>}
      {list.map((c) => (
        <div key={c.id} className="wl-in wl-settings-row wl-settings-source">
          {c.events !== null ? (
            <div className="wl-settings-name wl-settings-on">
              <span aria-hidden="true" className="wl-settings-on-dot" />
              Connected · {c.events} {c.events === 1 ? "event" : "events"} in the last 8 weeks
            </div>
          ) : (
            <div>
              <div className="wl-settings-name">Connected, but couldn’t read it</div>
              <div className="wl-settings-sub">{c.error}</div>
            </div>
          )}
          <button type="button" className="wl-settings-btn2" onClick={() => remove(c.id)} disabled={busy}>Remove</button>
        </div>
      ))}

      {loaded !== null && list.length < MAX_CALENDARS && (
        <form className="wl-settings-copy" onSubmit={connect}>
          <label htmlFor="wl-ical" className="wl-visually-hidden">Secret iCal link</label>
          <input
            id="wl-ical"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={list.length ? "Add another calendar’s iCal link" : "https://calendar.google.com/calendar/ical/…/basic.ics"}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            className="wl-settings-input"
            disabled={busy || demo}
          />
          <button type="submit" className="wl-settings-copybtn" disabled={busy || demo || !link.trim()}>
            {busy ? "Checking…" : "Connect"}
          </button>
        </form>
      )}
      {error && <div className="wl-settings-error" role="alert">{error}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- explore (admin)

function ExploreSection() {
  const { syncNow, syncStatus } = useStore();
  const now = useNow(30_000);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    syncStatus().then(setStatus).catch(() => setStatus(null));
  }, [syncStatus]);

  async function sync() {
    setSyncing(true);
    setResult(null);
    try {
      const r = await syncNow();
      if (r.status !== "ok" && r.status !== "no_change") setResult(describe(r));
      setStatus(await syncStatus());
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setSyncing(false);
    }
  }

  const last = status?.lastSync;
  const label = syncing
    ? "Syncing…"
    : last
      ? `Last synced ${formatAgo(Date.parse(last.finished_at), now)} · ${counts(last) || "every 2 days"}`
      : "Not synced yet · every 2 days";

  return (
    <section aria-labelledby="wl-s-q" className="wl-settings-section">
      <div className="wl-settings-heading-row">
        <h2 id="wl-s-q" className="wl-settings-heading">Explore questions</h2>
        <span className="wl-settings-chip">Admin</span>
      </div>
      <div className="wl-settings-card wl-settings-row">
        <div>
          <div className="wl-settings-name">Synced from your vault</div>
          <div className="wl-settings-sub">{label}</div>
          {status?.problem && !syncing && (
            <div className="wl-settings-error">
              {formatAgo(Date.parse(status.problem.finished_at), now)}: {status.problem.error ?? "the sync failed."}
            </div>
          )}
          {result && <div className={result.ok ? "wl-settings-sub" : "wl-settings-error"} role="status">{result.text}</div>}
        </div>
        <button type="button" className="wl-settings-btn2" onClick={sync} disabled={syncing}>
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>
    </section>
  );
}

// "3 added, 1 archived" (SPEC.md's sync line), or "".
function counts(run: { added: number; updated: number; archived: number }) {
  return [
    run.added && `${run.added} added`,
    run.updated && `${run.updated} updated`,
    run.archived && `${run.archived} archived`,
  ].filter(Boolean).join(", ");
}

function describe(r: SyncResult): { ok: boolean; text: string } {
  switch (r.status) {
    case "ok":
    case "no_change":
      return { ok: true, text: "" };
    case "too_soon":
      return { ok: false, text: "You just synced. Try again in a minute." };
    case "stopped_big_change":
    case "failed":
      return { ok: false, text: r.message };
  }
}
