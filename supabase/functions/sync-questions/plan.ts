// Pure logic for the question sync, shared by the Edge Function and the
// tests: no network, no Deno APIs.
//
// The note is read line by line. Each line the sync has handled before is
// remembered in question_lines (the question it became, or none if it was
// skipped). So a sync:
//   1. parseNote: splits the note into lines, each with its section heading
//   2. splitLines: unchanged lines (already remembered) keep their question
//      and its clean text; only new or edited lines go to the AI; lines no
//      longer in the note are dropped
//   3. buildPlan: turns the AI's answer into the changes we'll make. We never
//      trust that answer as-is:
//      - each new line is a clean question, a duplicate of one, or skipped
//      - an edited line can take over a question whose old line is gone
//        (an "orphan"), so its history stays; any other id is ignored
//      - a question is archived only when it has no lines left; the AI
//        can't archive or delete anything itself
//      - a line the AI didn't answer for isn't remembered, so it's tried
//        again next sync
// The 30% archive stop is enforced by the database (apply_question_sync).

export type NoteLine = { key: string; source: string; heading: string };
export type KnownLine = { source_key: string; source_text: string; source_heading: string; question_id: string | null };
export type LiveQuestion = { id: string; text: string; topic: string };

// What the AI is asked to return (see index.ts).
export type AiLine = {
  n: number; // which new line (see AiRequest.lines)
  action: "question" | "duplicate" | "skip";
  text: string | null; // the clean question, for "question"
  question_id: string | null; // "question": the orphan it rewords; "duplicate": the question it repeats
  same_as_line: number | null; // "duplicate" of another new line
};

export type Plan = {
  added: { id: string; text: string; topic: string; source_text: string }[];
  updates: { id: string; text: string; topic: string; source_text: string }[];
  archives: string[];
  lines: { source_key: string; source_text: string; source_heading: string; question_id: string | null }[];
  removedKeys: string[];
  retryLater: number; // new lines the AI didn't answer for
};

export const MAX_ARCHIVE_SHARE = 0.3;
const MAX_TEXT = 200;
const MAX_TOPIC = 80;

// ------------------------------------------------------------ 1. the note

// "  - What   is a moat? " and "- What is a moat?" are the same line.
export const lineKey = (line: string) => line.replace(/\s+/g, " ").trim();

// Every line that could be a question, with the heading it sits under.
// Skips headings, blank lines, front matter (--- … --- at the top), code
// blocks and dividers. Exact repeats are kept once.
//
// Two kinds of heading:
//   ## Finance            a Markdown heading
//   [[Finance]]           a line that is only a [[link]] (not itself a
//   - first question      bullet) with a bullet line right after it
export function parseNote(note: string): NoteLine[] {
  const out: NoteLine[] = [];
  const seen = new Set<string>();
  let heading = "";
  let inCode = false;
  const rows = note.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  if (rows[0]?.trim() === "---") {
    i = rows.findIndex((r, j) => j > 0 && r.trim() === "---") + 1 || rows.length;
  }
  for (; i < rows.length; i++) {
    const raw = rows[i];
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode || !line) continue;
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) {
      heading = h[1].trim();
      continue;
    }
    if (isLinkHeading(line, nextNonEmpty(rows, i))) {
      heading = line;
      continue;
    }
    if (/^([-*_]\s*){3,}$/.test(line)) continue; // divider
    const key = lineKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, source: line, heading });
  }
  return out;
}

const BULLET = /^([-*+]|\d+[.)])\s+/;
const LINK_ONLY = /^\[\[[^\]]+\]\]$/;

function isLinkHeading(line: string, next: string | undefined): boolean {
  return LINK_ONLY.test(line) && next !== undefined && BULLET.test(next);
}

function nextNonEmpty(rows: string[], i: number): string | undefined {
  for (let j = i + 1; j < rows.length; j++) if (rows[j].trim()) return rows[j].trim();
  return undefined;
}

// A question's topic: its section heading, tidied (no #, [[ ]], links,
// symbols or trailing colon), or "General" when it has no heading.
export function topicFor(heading: string): string {
  return cleanTopic(heading) || "General";
}

// ------------------------------------------------------- 2. what's changed

export type Split = {
  unchanged: (NoteLine & { known: KnownLine })[];
  fresh: NoteLine[]; // new or edited: these go to the AI
  removedKeys: string[]; // remembered lines no longer in the note
  orphans: LiveQuestion[]; // live questions no unchanged line points at
  others: LiveQuestion[]; // live questions some unchanged line points at
};

export function splitLines(lines: NoteLine[], known: KnownLine[], live: LiveQuestion[]): Split {
  const byKey = new Map(known.map((k) => [k.source_key, k]));
  const inNote = new Set(lines.map((l) => l.key));
  const unchanged: Split["unchanged"] = [];
  const fresh: NoteLine[] = [];
  for (const line of lines) {
    const k = byKey.get(line.key);
    if (k) unchanged.push({ ...line, known: k });
    else fresh.push(line);
  }
  const removedKeys = known.filter((k) => !inNote.has(k.source_key)).map((k) => k.source_key);

  const kept = new Set(unchanged.map((u) => u.known.question_id).filter((id): id is string => !!id));
  const orphans = live.filter((q) => !kept.has(q.id));
  const others = live.filter((q) => kept.has(q.id));

  return { unchanged, fresh, removedKeys, orphans, others };
}

// ------------------------------------------------------------ 3. the plan

export function buildPlan(
  split: Split,
  ai: { lines: AiLine[] },
  newId: () => string = () => crypto.randomUUID(),
): Plan {
  const plan: Plan = { added: [], updates: [], archives: [], lines: [], removedKeys: split.removedKeys, retryLater: 0 };

  const liveById = new Map([...split.orphans, ...split.others].map((q) => [q.id, q]));
  const orphanIds = new Set(split.orphans.map((q) => q.id));
  const claimed = new Set<string>(); // orphans taken over by an edited line or a duplicate
  const updates = new Map<string, Plan["updates"][number]>();
  const byText = new Map<string, string>(); // clean text (lower case) → question id
  for (const q of liveById.values()) byText.set(q.text.toLowerCase(), q.id);

  // Unchanged lines keep their question and its clean text. The topic
  // always follows the line's current heading (no AI needed), so every
  // sync keeps topics in line with the note.
  for (const u of split.unchanged) {
    const changedHeading = u.heading !== u.known.source_heading;
    const changedSource = u.source !== u.known.source_text;
    if (changedHeading || changedSource) {
      plan.lines.push({ source_key: u.key, source_text: u.source, source_heading: u.heading, question_id: u.known.question_id });
    }
    const q = u.known.question_id ? liveById.get(u.known.question_id) : undefined;
    if (q) {
      const topic = topicFor(u.heading);
      if (topic !== q.topic) updates.set(q.id, { id: q.id, text: q.text, topic, source_text: u.source });
    }
  }

  // New or edited lines, as the AI answered. One answer per line.
  const answers = new Map<number, AiLine>();
  for (const a of ai.lines) if (!answers.has(a.n)) answers.set(a.n, a);
  const lineQuestion = new Map<number, string | null>(); // n → question id (null = skipped)
  const later: { n: number; line: NoteLine; target: number }[] = [];

  split.fresh.forEach((line, n) => {
    const a = answers.get(n);
    if (!a) {
      plan.retryLater++;
      return;
    }
    const remember = (question_id: string | null) => {
      lineQuestion.set(n, question_id);
      plan.lines.push({ source_key: line.key, source_text: line.source, source_heading: line.heading, question_id });
    };

    if (a.action === "skip") return remember(null);

    if (a.action === "duplicate") {
      if (a.question_id && liveById.has(a.question_id)) {
        if (orphanIds.has(a.question_id)) claimed.add(a.question_id);
        return remember(a.question_id);
      }
      if (a.same_as_line !== null && a.same_as_line !== n && a.same_as_line >= 0 && a.same_as_line < split.fresh.length) {
        later.push({ n, line, target: a.same_as_line });
        return;
      }
      plan.retryLater++; // a duplicate of nothing we know
      return;
    }

    // "question"
    const text = cleanText(a.text);
    if (!text) {
      plan.retryLater++;
      return;
    }
    const topic = topicFor(line.heading);
    // Same clean text as a question we already have: one question.
    const same = byText.get(text.toLowerCase());
    if (same && same !== a.question_id) {
      if (orphanIds.has(same)) claimed.add(same);
      return remember(same);
    }
    // An edited line takes over its old question (history stays).
    if (a.question_id && orphanIds.has(a.question_id) && !claimed.has(a.question_id)) {
      claimed.add(a.question_id);
      updates.set(a.question_id, { id: a.question_id, text, topic, source_text: line.source });
      byText.set(text.toLowerCase(), a.question_id);
      return remember(a.question_id);
    }
    const id = newId();
    plan.added.push({ id, text, topic, source_text: line.source });
    byText.set(text.toLowerCase(), id);
    remember(id);
  });

  // Duplicates of other new lines, once those are settled.
  for (const d of later) {
    const target = lineQuestion.get(d.target);
    if (target === undefined) {
      plan.retryLater++;
      continue;
    }
    lineQuestion.set(d.n, target);
    plan.lines.push({ source_key: d.line.key, source_text: d.line.source, source_heading: d.line.heading, question_id: target });
  }

  // A question with no lines left (and no edited line taking it over) is
  // archived. Never deleted.
  plan.archives = split.orphans.filter((q) => !claimed.has(q.id)).map((q) => q.id);
  plan.updates = [...updates.values()].filter((u) => !plan.archives.includes(u.id));
  return plan;
}

// ----------------------------------------------------------- tidy helpers

// Belt and braces on top of the AI's cleaning: no links, no [[ ]], one line.
export function cleanText(text: string | null | undefined): string {
  return stripLinks(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

// A heading as a topic: no "#", links, [[ ]], leading symbols/emoji or
// trailing colon.
export function cleanTopic(heading: string): string {
  return stripLinks(heading)
    .replace(/^#+\s*/, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[:\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TOPIC);
}

//   [text](url) → text   ![alt](img) → (removed)   [[Page|Alias]] → Alias
//   [[Page#Part]] → Page   <https://…> and bare https://… → (removed)
export function stripLinks(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]|#]*)(?:#[^\]]*)?\]\]/g, "$1")
    .replace(/<https?:\/\/[^>\s]*>/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[ \t]+$/gm, "");
}

// Hex SHA-256 of the note: the fingerprint that lets a sync stop early when
// the note hasn't changed. The version tag makes the first sync after a
// change to how questions are made run in full.
export const SYNC_VERSION = "clean-v2"; // v2: [[link]] headings, topics from headings
export async function fingerprint(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${SYNC_VERSION}\n${text}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
