// Pure logic for the question sync, shared by the Edge Function and the
// tests: no network, no Deno APIs.
//
// The AI suggests one instruction per question (keep / update / add /
// archive). We never trust that list as-is. buildPlan turns it into the
// changes we'll actually make:
//   - only "keep", "update", "add" and "archive" exist; anything else
//     (e.g. "delete") is dropped, so nothing can ever be deleted
//   - update / archive must name one of the person's live questions
//   - a live question the AI didn't mention is kept
//   - one instruction per question; duplicate adds are skipped
// The 30% archive stop is enforced by the database (apply_question_sync), so
// it holds even if this code changes. archiveShare is here for logging.

export type LiveQuestion = { id: string; text: string; topic: string };

export type AiItem = {
  action: string;
  id: string | null;
  text: string | null;
  topic: string | null;
};

export type Plan = {
  adds: { text: string; topic: string }[];
  updates: { id: string; text: string; topic: string }[];
  archives: string[];
  ignored: number; // instructions that were dropped
  archiveShare: number; // archives ÷ live questions (0 when there are none)
};

export const MAX_ARCHIVE_SHARE = 0.3;
const MAX_TEXT = 500;
const MAX_TOPIC = 120;

const clean = (s: string | null | undefined, max: number) =>
  (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function buildPlan(live: LiveQuestion[], items: AiItem[]): Plan {
  const byId = new Map(live.map((q) => [q.id, q]));
  const handled = new Set<string>();
  const known = new Set(live.map((q) => clean(q.text, MAX_TEXT).toLowerCase()));
  const plan: Plan = { adds: [], updates: [], archives: [], ignored: 0, archiveShare: 0 };

  for (const item of items) {
    const action = item.action;
    if (action === "add") {
      const text = clean(item.text, MAX_TEXT);
      const key = text.toLowerCase();
      if (!text || known.has(key)) {
        plan.ignored++;
        continue;
      }
      known.add(key);
      plan.adds.push({ text, topic: clean(item.topic, MAX_TOPIC) });
      continue;
    }

    if (action !== "keep" && action !== "update" && action !== "archive") {
      plan.ignored++; // "delete" or anything unexpected
      continue;
    }
    const q = item.id ? byId.get(item.id) : undefined;
    if (!q || handled.has(q.id)) {
      plan.ignored++;
      continue;
    }
    handled.add(q.id);

    if (action === "archive") {
      plan.archives.push(q.id);
    } else if (action === "update") {
      const text = clean(item.text, MAX_TEXT);
      const topic = item.topic === null ? q.topic : clean(item.topic, MAX_TOPIC);
      if (!text) {
        plan.ignored++;
        continue;
      }
      if (text !== q.text || topic !== q.topic) plan.updates.push({ id: q.id, text, topic });
    }
    // keep: nothing to do
  }

  plan.archiveShare = live.length ? plan.archives.length / live.length : 0;
  return plan;
}

// SPEC.md: "Links in the note are ignored in v1; they stay in Obsidian."
// Turns links into their plain text so the AI sees only the questions:
//   [text](url) → text   ![alt](img) → (removed)   [[Page|Alias]] → Alias
//   [[Page#Part]] → Page   <https://…> and bare https://… → (removed)
export function stripLinks(note: string): string {
  return note
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]|#]*)(?:#[^\]]*)?\]\]/g, "$1")
    .replace(/<https?:\/\/[^>\s]*>/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[ \t]+$/gm, "");
}

// Hex SHA-256 of the note: the fingerprint that lets a sync stop early
// when the note hasn't changed.
export async function fingerprint(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
