// Sorting a session into a kind of work, from its goal and output. Pure:
// the Claude call is passed in (index.ts uses Haiku; tests use a fake).
export const WORK_TYPES = ["writing", "building", "reading", "planning", "admin", "other"] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export const MODEL = "claude-haiku-5-5";

export const SYSTEM = `You sort one focus session into a kind of work, from the goal the person set before it and what they wrote afterwards about what they produced.

- writing: drafting or editing prose (essays, chapters, papers, posts, notes meant to be read).
- building: making something that runs or is made: code, designs, models, spreadsheets, experiments.
- reading: reading, watching or studying material, taking notes for yourself.
- planning: deciding what to do: outlines, plans, roadmaps, prioritising, thinking through a problem.
- admin: email, forms, scheduling, errands, tidying, applications.
- other: anything else, or too vague to tell.

Answer with the one kind that fits most of the session.`;

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["work_type"],
  properties: { work_type: { type: "string", enum: [...WORK_TYPES] } },
};

// The text Claude sees, or null when there's nothing to go on.
export function sessionText(goal: string | null, output: string | null): string | null {
  const g = goal?.trim().slice(0, 500);
  const o = output?.trim().slice(0, 500);
  if (!g && !o) return null;
  return `Goal: ${g || "(none)"}\nWhat they produced: ${o || "(none)"}`;
}

export function readWorkType(reply: string): WorkType | null {
  try {
    const t = JSON.parse(reply)?.work_type;
    return (WORK_TYPES as readonly string[]).includes(t) ? (t as WorkType) : null;
  } catch {
    return null;
  }
}

// The kind of work, or null (no text, or no usable answer).
export async function classify(goal: string | null, output: string | null, ask: (system: string, user: string) => Promise<string>): Promise<WorkType | null> {
  const text = sessionText(goal, output);
  if (!text) return null;
  return readWorkType(await ask(SYSTEM, text));
}
